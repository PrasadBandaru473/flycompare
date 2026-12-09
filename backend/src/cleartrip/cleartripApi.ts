// Cleartrip.ae / Flyin baseline search via the jsonV3 results endpoint.
// Single cold GET (load-balancer cookies only, no cf_clearance), confirmed working:
//   GET /flight/search/v2/results?from=DXB&to=BOM&depart_date=DD/MM/YYYY
//       &class=Economy&adults=1&responseType=jsonV3&utm_currency=AED&x_traffic_channel=ct_scrapper
// Response: { cards:[[card,...]], sectors:{key:{flights:{segments:[...]}}}, jsons:{airline_names,ap,...} }
// Each card: priceBreakup.totalPrice (already AED when utm_currency=AED), airlineCodes,
// maxStopsInSectors, totalDurationInMinutes, firstDeparture/lastArrival {time}.
//
// Note: Flyin.com's web app calls this same cleartrip.ae API. Prices are returned
// directly in the requested currency, so no FX step is needed for the baseline.
import axios from 'axios'
import { randomUUID } from 'node:crypto'
import { log } from '../log'
import type { SearchParams } from '../competitors/registry'
import type { FlightResult } from './types'

const BASE = (process.env.CLEARTRIP_BASE_URL ?? 'https://cleartrip.ae').replace(/\/$/, '')
const CHANNEL = process.env.CLEARTRIP_TRAFFIC_CHANNEL ?? 'ct_scrapper'
const CURRENCY = process.env.CLEARTRIP_CURRENCY ?? 'AED'
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36'

function toDDMMYYYY(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}
function cabinFor(c: SearchParams['cabinClass']): string {
  return c === 'business' ? 'Business' : c === 'first' ? 'First' : 'Economy'
}
function fmtDuration(min: number): string {
  if (!Number.isFinite(min) || min <= 0) return ''
  return `${Math.floor(min / 60)}h ${min % 60}m`
}

export interface CleartripSearch {
  flights: FlightResult[]
  airlineNames: Record<string, string> // reusable code→name dictionary
}

export async function searchCleartrip(
  params: SearchParams,
  platform: 'cleartrip' | 'flyin',
): Promise<CleartripSearch> {
  const query = {
    from: params.origin,
    to: params.destination,
    origin: params.origin,
    destination: params.destination,
    depart_date: toDDMMYYYY(params.departureDate),
    class: cabinFor(params.cabinClass),
    adults: String(Math.max(1, params.adults)),
    childs: String(params.children ?? 0),
    infants: String(params.infants ?? 0),
    mobileApp: 'true',
    responseType: 'jsonV3',
    utm_currency: CURRENCY,
    dc_enabled: 'true',
    x_traffic_channel: CHANNEL,
  }

  log('cleartrip-api', `GET ${BASE}/flight/search/v2/results?from=${query.from}&to=${query.to}&depart_date=${query.depart_date} (${CURRENCY})`)
  const res = await axios.get(`${BASE}/flight/search/v2/results`, {
    params: query,
    timeout: 30000,
    headers: {
      accept: 'application/json',
      'accept-language': 'en',
      'app-agent': 'DESKTOP',
      'content-type': 'application/json',
      'preferred-language': 'en',
      'x-multi-airline': 'true',
      'x-time-zone': 'Asia/Calcutta',
      x_ct_sourcetype: 'DESKTOP',
      x_traffic_channel: CHANNEL,
      'user-agent': UA,
    },
  })

  const d = res.data ?? {}
  const cards: any[] = d?.cards?.[0] ?? []
  const sectors: Record<string, any> = d?.sectors ?? {}
  const airlineNames: Record<string, string> = d?.jsons?.airline_names ?? {}

  const flights: FlightResult[] = []
  for (const c of cards) {
    const pb = c?.priceBreakup ?? {}
    const price = typeof pb.totalPrice === 'number' ? pb.totalPrice : pb.pr
    if (!(typeof price === 'number' && price > 0)) continue

    const sector = sectors[c?.sectorKeys?.[0]]
    const segs: any[] = sector?.flights?.segments ?? []
    const first = segs[0]
    const last = segs[segs.length - 1]
    const code: string = c?.airlineCodes?.[0] ?? ''
    const flightNumbers: string[] = segs
      .map((s) => s?.flightNumber)
      .filter((n): n is string => typeof n === 'string')
    const segments = segs
      .filter((s) => s?.flightNumber)
      .map((s) => ({
        flightNumber: s.flightNumber as string,
        departureTime: s?.departure?.time ?? '',
        arrivalTime: s?.arrival?.time ?? '',
        origin: s?.departure?.airportCode ?? '',
        destination: s?.arrival?.airportCode ?? '',
      }))

    flights.push({
      id: c?.id ?? randomUUID(),
      airline: airlineNames[code] ?? first?.flightName ?? code ?? 'Unknown',
      flightNumber: first?.flightNumber ?? code,
      flightNumbers,
      segments,
      origin: first?.departure?.airportCode ?? params.origin,
      destination: last?.arrival?.airportCode ?? params.destination,
      departureTime: c?.firstDeparture?.time ?? first?.departure?.time ?? '',
      arrivalTime: c?.lastArrival?.time ?? last?.arrival?.time ?? '',
      duration: fmtDuration(c?.totalDurationInMinutes ?? 0),
      stops: c?.maxStopsInSectors ?? 0,
      priceAED: Math.round(price),
      cabinClass: params.cabinClass,
      platform,
    })
  }

  flights.sort((a, b) => a.priceAED - b.priceAED)
  log('cleartrip-api', `parsed ${cards.length} cards → ${flights.length} flights`)
  return { flights, airlineNames }
}
