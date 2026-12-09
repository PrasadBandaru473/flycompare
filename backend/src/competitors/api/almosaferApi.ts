// Almosafer flight search via its public JSON API (Cleartrip/ENIGMA "Nexus"
// platform). Two-step async protocol, confirmed working cold (no cookies / no
// cf_clearance) with the static client token:
//   1. GET  /flight/search?query=DXB-BOM/2026-06-25/Economy/1Adult  -> { next, request }
//   2. POST /flight/async-search-result  { next, request }          -> { res[], next }
//      poll until next.get is empty; itineraries accumulate in res[].data.itinerary
//
// We pick the cheapest itinerary by price.totals.total (native currency, e.g. SAR)
// and derive airline / stops / duration from the leg list.
//
// ⚠️ This is a competitor's private API. Fine for a POC, but using it in a shipped
// product is a ToS/legal decision to make deliberately. Token + base URL are env-
// overridable. NOTE: confirmed reachable from a residential IP; a datacenter/server
// IP may be challenged by Cloudflare — verify from the deployment host.
import axios from 'axios'
import type { ParsedOffer, SearchParams, FlightMatch } from '../types'
import { pickMatch, normTime, type Candidate } from '../match'
import { log } from '../../log'

const BASE = process.env.ALMOSAFER_BASE_URL ?? 'https://www.almosafer.com/api/v3/flights/flight'
const TOKEN = process.env.ALMOSAFER_API_TOKEN ?? ''
const CURRENCY = process.env.ALMOSAFER_CURRENCY ?? 'SAR'
const MAX_POLLS = Number(process.env.ALMOSAFER_MAX_POLLS ?? 5)
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36'

// Modest IATA→name map for display; unknown codes fall back to the code itself.
const AIRLINES: Record<string, string> = {
  EK: 'Emirates', FZ: 'flydubai', EY: 'Etihad', SV: 'Saudia', XY: 'flynas',
  F3: 'flyadeal', J9: 'Jazeera Airways', WY: 'Oman Air', GF: 'Gulf Air', QR: 'Qatar Airways',
  '6E': 'IndiGo', AI: 'Air India', SG: 'SpiceJet', UK: 'Vistara', IX: 'Air India Express',
  OV: 'SalamAir', G9: 'Air Arabia', KU: 'Kuwait Airways', MS: 'EgyptAir', TK: 'Turkish Airlines',
  AKB: 'AirBlue', PK: 'PIA', WK: 'flynas', RJ: 'Royal Jordanian',
}

function headers(extra: Record<string, string> = {}) {
  return {
    accept: 'application/json, text/javascript',
    token: TOKEN,
    'x-authorization': `Bearer ${TOKEN}`,
    'x-app-name': 'ct-web-flights-app-desktop-almosafer',
    'x-currency': CURRENCY,
    'x-locale': 'en',
    'x-platform': 'web',
    'x-bt': 'next',
    'user-agent': UA,
    origin: 'https://www.almosafer.com',
    ...extra,
  }
}

function cabinFor(c: SearchParams['cabinClass']): string {
  return c === 'business' ? 'Business' : c === 'first' ? 'First' : 'Economy'
}

function buildQuery(p: SearchParams): string {
  // e.g. "DXB-BOM/2026-06-25/Economy/1Adult"
  return `${p.origin}-${p.destination}/${p.departureDate}/${cabinFor(p.cabinClass)}/${Math.max(1, p.adults)}Adult`
}

function fmtDuration(min: number): string {
  if (!Number.isFinite(min) || min <= 0) return ''
  return `${Math.floor(min / 60)}h ${min % 60}m`
}

export async function fetchAlmosaferOffer(
  p: SearchParams,
  match?: FlightMatch,
): Promise<ParsedOffer | null> {
  const query = buildQuery(p)

  // 1) initiate — returns the cursor (next) and the echoed request we poll with.
  const init = await axios.get(`${BASE}/search`, {
    params: { query },
    headers: headers(),
    timeout: 12000,
  })
  let next = init.data?.next
  const request = init.data?.request
  if (!next || !request) {
    log('almosafer-api', `initiate returned no cursor for ${query}`)
    return null
  }
  log('almosafer-api', `initiate ok (${query}) — polling…`)

  // 2) poll until the provider list (next.get) drains or we hit the cap.
  const itineraries: any[] = []
  const legMap = new Map<string, any>()
  for (let i = 0; i < MAX_POLLS; i++) {
    const poll = await axios.post(
      `${BASE}/async-search-result`,
      { next, request },
      { headers: headers({ 'content-type': 'application/json', 'x-filters': 'a' }), timeout: 15000 },
    )
    const res: any[] = poll.data?.res ?? []
    for (const r of res) {
      const data = r?.data
      if (!data) continue
      if (Array.isArray(data.itinerary)) itineraries.push(...data.itinerary)
      if (Array.isArray(data.leg)) for (const l of data.leg) if (l?.id) legMap.set(l.id, l)
    }
    next = poll.data?.next
    if (!next || !Array.isArray(next.get) || next.get.length === 0) break
  }
  log('almosafer-api', `collected ${itineraries.length} itineraries`)

  // 3) build a candidate per itinerary, then match the selected flight
  //    (or take cheapest when no selection context is provided).
  const candidates: Candidate[] = []
  let reportedCur = ''
  for (const it of itineraries) {
    const total = it?.price?.totals?.total
    if (!(typeof total === 'number' && total > 0)) continue
    if (!reportedCur) reportedCur = it?.price?.totals?.currency || ''

    const carrier: string =
      it.validatingCarrier ??
      (Array.isArray(it.flightCodes) ? String(it.flightCodes[0]).split('-')[0] : '') ??
      ''

    let durationMin = 0
    let stops = 0
    const legDeps: string[] = []
    const legArrs: string[] = []
    const legIds: string[] = it.legId ?? []
    legIds.forEach((lid: string) => {
      const leg = legMap.get(lid)
      if (!leg) return
      const v = leg?.duration?.value
      if (typeof v === 'number') durationMin += v
      if (typeof leg?.stopCount === 'number') stops += leg.stopCount
      legDeps.push(normTime(leg?.departure))
      legArrs.push(normTime(leg?.arrival))
    })
    if (!stops && Array.isArray(it.path) && it.path.length > 1) stops = it.path.length - 1

    const flightNumbers: string[] = Array.isArray(it.flightCodes)
      ? it.flightCodes
      : Array.isArray(it.path)
        ? it.path
        : []
    const firstDep = legDeps[0] ?? ''
    const lastArr = legArrs[legArrs.length - 1] ?? ''

    // Per-segment timing for precise matching. When legs map 1:1 to flights, zip
    // each flight number with its leg's departure; otherwise only the first time
    // is reliable (the matcher then degrades to flight-set + first-departure).
    const segments =
      flightNumbers.length === legDeps.length
        ? flightNumbers.map((fn, i) => ({ flightNumber: fn, departureTime: legDeps[i] || undefined }))
        : flightNumbers.map((fn, i) => ({ flightNumber: fn, departureTime: i === 0 ? firstDep || undefined : undefined }))

    candidates.push({
      flightNumbers,
      departureTime: firstDep || undefined,
      arrivalTime: lastArr || undefined,
      stops,
      segments,
      offer: {
        price: Math.round(total), // round off decimals (e.g. 471.11 → 471)
        currency: it?.price?.totals?.currency || CURRENCY,
        airline: AIRLINES[carrier] ?? carrier ?? 'Unknown',
        stops,
        duration: fmtDuration(durationMin),
        flightNumbers,
      },
    })
  }

  const picked = pickMatch(match, candidates)
  const cur = reportedCur || CURRENCY
  log(
    'almosafer-api',
    match?.flightNumbers?.length
      ? `match ${match.flightNumbers.join(',')} → ${picked ? `${picked.airline} ${picked.price} ${cur}` : 'no match'}`
      : `cheapest → ${picked ? `${picked.airline} ${picked.price} ${cur}` : 'none'}`,
  )
  return picked
}
