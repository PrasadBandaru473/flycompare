// Almatar flight search (Saudi OTA). Three-step flow, works cold:
//   1. POST /search { currency, classType, connectionType, legs:[{departDateTime(unix s),
//      originCode, destinationCode, originLocationType:'A', destinationLocationType:'A'}],
//      pax, responseVersion:'r4', accumulateResp:true } -> { requestId: <searchId> }
//   2. GET (SSE) /search/results/{searchId}?ab-testing=c28 -> "data:" events that
//      ACCUMULATE; the richest event carries { itineraries, legs, segments, staticData.airlines }.
// Each itinerary: IteneraryTotalFareAmount / PerPersonTotalFareAmount (SAR), Legs[].
// Leg.Segments[] -> segment: SegmentMarketingAirline + SegmentFlightNumber (=> "F3-505"),
// SegmentDepartureDateTime (local ISO). We match the selected flight and return the fare.
import axios from 'axios'
import { pickMatch, normTime, type Candidate } from '../match'
import { log } from '../../log'
import type { ParsedOffer, SearchParams, FlightMatch } from '../types'

const BASE = process.env.ALMATAR_BASE_URL ?? 'https://almatar.com/api/v3/flights-consumer'
const CURRENCY = process.env.ALMATAR_CURRENCY ?? 'SAR'
const MAX_MS = Number(process.env.ALMATAR_MAX_MS ?? 15000)
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36'

function headers(extra: Record<string, string> = {}) {
  return {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'en',
    'content-type': 'application/json',
    origin: 'https://almatar.com',
    referer: 'https://almatar.com/en/flights/list/',
    platform: 'web',
    'ab-testing': 'c28',
    'device-id': 'c68a7b53-5eb6-3a4d-0067-4b9a70045e5b',
    'x-ccc': 'in',
    'x-market': 'ww',
    'user-agent': UA,
    ...extra,
  }
}

function cabinFor(c: SearchParams['cabinClass']): string {
  return c === 'business' ? 'Business' : c === 'first' ? 'First' : 'Economy'
}
function depUnix(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000)
}
function fmtDuration(min: number): string {
  return min > 0 ? `${Math.floor(min / 60)}h ${min % 60}m` : ''
}

// Consume the accumulating SSE stream; resolve with the richest data object
// (most itineraries) once the stream ends or MAX_MS elapses.
function streamResults(searchId: string): Promise<any | null> {
  return new Promise((resolve) => {
    let best: any = null
    let bestN = -1
    let buf = ''
    let done = false
    const finish = (v: any) => {
      if (!done) {
        done = true
        resolve(v)
      }
    }
    axios
      .get(`${BASE}/search/results/${encodeURIComponent(searchId)}?ab-testing=c28`, {
        headers: headers({ accept: 'text/event-stream' }),
        responseType: 'stream',
        timeout: 0,
      })
      .then((res) => {
        const stream = res.data
        const cap = setTimeout(() => {
          stream.destroy()
          finish(best)
        }, MAX_MS)
        stream.on('data', (chunk: Buffer) => {
          buf += chunk.toString('utf8')
          let idx: number
          while ((idx = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, idx)
            buf = buf.slice(idx + 1)
            if (!line.startsWith('data:')) continue
            const s = line.slice(5).trim()
            if (!s || s[0] !== '{') continue
            try {
              const d = JSON.parse(s)?.data
              const n = d?.itineraries ? Object.keys(d.itineraries).length : 0
              if (d && n >= bestN) {
                best = d
                bestN = n
              }
            } catch {
              /* partial/non-JSON */
            }
          }
        })
        stream.on('end', () => {
          clearTimeout(cap)
          finish(best)
        })
        stream.on('error', () => {
          clearTimeout(cap)
          finish(best)
        })
      })
      .catch(() => finish(null))
  })
}

export async function fetchAlmatarOffer(p: SearchParams, match?: FlightMatch): Promise<ParsedOffer | null> {
  const body = {
    requestId: String(Date.now()),
    currency: CURRENCY,
    classType: cabinFor(p.cabinClass),
    connectionType: 'OneWay',
    directFlights: false,
    flexibleDates: false,
    legs: [
      {
        departDateTime: String(depUnix(p.departureDate)),
        destinationCode: p.destination,
        originCode: p.origin,
        originLocationType: 'A',
        destinationLocationType: 'A',
      },
    ],
    pax: { adult: Math.max(1, p.adults), child: p.children ?? 0, lapInfant: p.infants ?? 0, infantOnChair: 0 },
    responseVersion: 'r4',
    accumulateResp: true,
  }

  const init = await axios.post(`${BASE}/search`, body, { headers: headers(), timeout: 15000 })
  const searchId: string | undefined = init.data?.requestId
  if (!searchId) {
    log('almatar-api', `no searchId for ${p.origin}->${p.destination}`)
    return null
  }
  log('almatar-api', `search ${p.origin}->${p.destination} id=${searchId} — streaming…`)

  const data = await streamResults(searchId)
  const itineraries = data?.itineraries ?? {}
  const legs = data?.legs ?? {}
  const segs = data?.segments ?? {}
  const airlines = data?.staticData?.airlines ?? {}

  const candidates: Candidate[] = []
  let reportedCur = ''
  for (const itin of Object.values<any>(itineraries)) {
    const price = itin?.PerPersonTotalFareAmount ?? itin?.IteneraryTotalFareAmount
    if (!(typeof price === 'number' && price > 0)) continue
    if (!reportedCur) reportedCur = itin?.IteneraryTotalFareCurrency || ''

    const segList: any[] = []
    let stops = 0
    for (const legId of itin.Legs ?? []) {
      const leg = legs[legId]
      if (!leg) continue
      if (typeof leg.LegTotalNoOfStops === 'number') stops += leg.LegTotalNoOfStops
      for (const sid of leg.Segments ?? []) {
        const s = segs[sid]
        if (s) segList.push(s)
      }
    }
    if (!segList.length) continue

    const segments = segList.map((s) => ({
      flightNumber: `${s.SegmentMarketingAirline}-${s.SegmentFlightNumber}`,
      departureTime: normTime(s.SegmentDepartureDateTime),
    }))
    const flightNumbers = segments.map((s) => s.flightNumber)
    const first = segList[0]
    const last = segList[segList.length - 1]
    const durationMin = segList.reduce((a, s) => a + (s.SegmentElapsedTime || 0), 0)
    const carrier: string = first.SegmentMarketingAirline
    const nStops = stops || Math.max(0, segList.length - 1)

    candidates.push({
      flightNumbers,
      departureTime: normTime(first.SegmentDepartureDateTime),
      arrivalTime: normTime(last.SegmentArrivalDateTime),
      stops: nStops,
      segments,
      offer: {
        price: Math.round(price),
        currency: itin?.IteneraryTotalFareCurrency || CURRENCY,
        airline: airlines[carrier]?.name ?? carrier ?? 'Unknown',
        stops: nStops,
        duration: fmtDuration(durationMin),
        flightNumbers,
      },
    })
  }

  const picked = pickMatch(match, candidates)
  const cur = reportedCur || CURRENCY
  log(
    'almatar-api',
    `${candidates.length} itineraries (cur=${cur}) → ${picked ? `${picked.airline} ${picked.price} ${cur}` : 'no match'}`,
  )
  return picked
}
