// Wego flight search (metasearch). Two-step flow, works COLD (no cookies/cf_clearance):
//   1. POST /api/v3/metasearch/flights/searches -> { search:{ id: "<searchId>msr" } }
//   2. GET .../searches/{id}/results?offset=0&isLastPolling=false (cumulative snapshot)
// Result: { fares[], trips[], legs[], airlines[] }.
//   fare.price.totalAmount (SAR) + fare.tripId -> trip.legIds[] -> leg.segments[]
//   (designatorCode e.g. "WY612", departureDateTime). Match selected flight, return fare.
//
// IMPORTANT: Cloudflare challenges Node/axios's TLS+header fingerprint (cold 403),
// but Python urllib passes cold (verified 2026-06-18 — python create+poll returns a
// searchId + full results while axios on the SAME machine/IP gets 403). So we run the
// create+poll through a small Python helper (wego_fetch.py) that emits the results
// snapshot JSON, and parse + match it here in TS.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { pickMatch, normTime, type Candidate } from '../match'
import { log } from '../../log'
import type { ParsedOffer, SearchParams, FlightMatch } from '../types'

const CURRENCY = process.env.WEGO_CURRENCY ?? 'SAR'
const PYTHON = process.env.PYTHON_BIN ?? 'python3'
const HELPER = join(dirname(fileURLToPath(import.meta.url)), 'wego_fetch.py')
const SPAWN_TIMEOUT_MS = Number(process.env.WEGO_MAX_MS ?? 12000) + 8000

function cabinFor(c: SearchParams['cabinClass']): string {
  return c === 'business' ? 'business' : c === 'first' ? 'first' : 'economy'
}
function fmtDuration(min: number): string {
  return min > 0 ? `${Math.floor(min / 60)}h ${min % 60}m` : ''
}

// Run the Python helper; resolve with the parsed results snapshot (or null).
function fetchSnapshot(p: SearchParams): Promise<any | null> {
  return new Promise((resolve) => {
    const args = [
      HELPER,
      p.origin,
      p.destination,
      p.departureDate,
      p.returnDate ?? '-',
      String(Math.max(1, p.adults)),
      String(p.children ?? 0),
      String(p.infants ?? 0),
      cabinFor(p.cabinClass),
    ]
    let out = ''
    let errOut = ''
    let done = false
    const finish = (v: any) => {
      if (!done) {
        done = true
        resolve(v)
      }
    }
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(PYTHON, args, { env: process.env })
    } catch (e: any) {
      log('wego-api', `spawn failed: ${e?.message}`)
      return finish(null)
    }
    const kill = setTimeout(() => {
      child.kill('SIGKILL')
      log('wego-api', 'helper timed out')
      finish(null)
    }, SPAWN_TIMEOUT_MS)
    child.stdout?.on('data', (d) => (out += d.toString()))
    child.stderr?.on('data', (d) => (errOut += d.toString()))
    child.on('error', (e) => {
      clearTimeout(kill)
      log('wego-api', `helper error: ${e.message}`)
      finish(null)
    })
    child.on('close', (code) => {
      clearTimeout(kill)
      if (code !== 0 || !out.trim()) {
        log('wego-api', `helper exit ${code}${errOut ? ` — ${errOut.trim()}` : ''}`)
        return finish(null)
      }
      try {
        finish(JSON.parse(out))
      } catch {
        log('wego-api', 'helper output not JSON')
        finish(null)
      }
    })
  })
}

export async function fetchWegoOffer(p: SearchParams, match?: FlightMatch): Promise<ParsedOffer | null> {
  const snapshot = await fetchSnapshot(p)
  if (!snapshot) return null

  const fares: any[] = snapshot?.fares ?? []
  const trips: any[] = snapshot?.trips ?? []
  const legsArr: any[] = snapshot?.legs ?? []
  // `airlines` is a list of { code, name } (not a keyed object) — index by code.
  const airlinesRaw = snapshot?.airlines
  const airlineName = new Map<string, string>(
    Array.isArray(airlinesRaw)
      ? airlinesRaw.map((a: any) => [a.code, a.name])
      : Object.entries(airlinesRaw ?? {}).map(([k, v]: any) => [k, v?.name ?? v]),
  )
  const tripsById = new Map(trips.map((t) => [t.id, t]))
  const legsById = new Map(legsArr.map((l) => [l.id, l]))

  const candidates: Candidate[] = []
  let reportedCur = ''
  for (const fare of fares) {
    const price = fare?.price?.totalAmount
    if (!(typeof price === 'number' && price > 0)) continue
    if (!reportedCur) reportedCur = fare?.price?.currencyCode || ''

    const trip = tripsById.get(fare.tripId)
    const fareLegs = (trip?.legIds ?? []).map((id: string) => legsById.get(id)).filter(Boolean)
    if (!fareLegs.length) continue

    const segments: { flightNumber: string; departureTime: string }[] = []
    let stops = 0
    let durationMin = 0
    for (const leg of fareLegs) {
      stops += Number(leg.stopoversCount ?? 0)
      durationMin += Number(leg.durationMinutes ?? 0)
      for (const s of leg.segments ?? []) {
        if (s?.transportType && s.transportType !== 'FLIGHT') continue
        segments.push({ flightNumber: s.designatorCode, departureTime: normTime(s.departureDateTime) })
      }
    }
    if (!segments.length) continue

    const flightNumbers = segments.map((s) => s.flightNumber)
    const firstLeg = fareLegs[0]
    const lastLeg = fareLegs[fareLegs.length - 1]
    const carrier: string = firstLeg.segments?.[0]?.airlineCode ?? firstLeg.airlineCodes?.[0] ?? ''
    const nStops = fareLegs.length === 1 ? stops : Math.max(0, segments.length - fareLegs.length)

    candidates.push({
      flightNumbers,
      departureTime: normTime(firstLeg.departureTime) || normTime(firstLeg.segments?.[0]?.departureDateTime),
      arrivalTime: normTime(lastLeg.arrivalTime) || normTime(lastLeg.segments?.at(-1)?.arrivalDateTime),
      stops: nStops,
      segments,
      offer: {
        price: Math.round(price),
        currency: fare?.price?.currencyCode || CURRENCY,
        airline: airlineName.get(carrier) ?? carrier ?? 'Unknown',
        stops: nStops,
        duration: fmtDuration(durationMin),
        flightNumbers,
      },
    })
  }

  const picked = pickMatch(match, candidates)
  const cur = reportedCur || CURRENCY
  const total = typeof snapshot?.count === 'number' ? snapshot.count : fares.length
  log(
    'wego-api',
    `${candidates.length} candidates / ${total} total fares (cur=${cur}) → ${picked ? `${picked.airline} ${picked.price} ${cur}` : 'no match'}`,
  )
  return picked
}
