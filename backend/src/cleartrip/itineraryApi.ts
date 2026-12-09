// Resolve the user's SELECTED flight from a Cleartrip itinerary id.
//   GET https://cleartrip.ae/itin/itinerary/{itinId}
// Returns { searchParams, selectedFlight } so a comparison can be triggered with
// just the itinerary id (e.g. read from the WebView URL on the itinerary page).
//
// Response shape (verified): { searchCriteria{from,to,departDate,paxInfo},
//   flights[0]{ segments[]{airline,flightNumber,formattedDepartDateTime,
//   formattedArrivalDateTime,cabinType}, stopCount, totalDuration },
//   fares[]{ price, selected } }. Prices are in the site currency (AED).
import axios from 'axios'
import { normTime } from '../competitors/match'
import { log } from '../log'
import type { SearchParams } from '../competitors/registry'
import type { SelectedFlight } from '../agent/state'

const BASE = (process.env.CLEARTRIP_BASE_URL ?? 'https://cleartrip.ae').replace(/\/$/, '')
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36'

export interface ItinerarySelection {
  searchParams: SearchParams
  selectedFlight: SelectedFlight
}

function cabinFor(c?: string): SearchParams['cabinClass'] {
  const u = String(c ?? '').toUpperCase()
  return u === 'BUSINESS' ? 'business' : u === 'FIRST' ? 'first' : 'economy'
}
function fmtDurationFromSeconds(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return ''
  const m = Math.round(sec / 60)
  return `${Math.floor(m / 60)}h ${m % 60}m`
}
function code(airline?: string, num?: string | number): string {
  const a = String(airline ?? '').trim()
  const n = String(num ?? '').trim()
  return a && n ? `${a}-${n}` : n || a
}

export async function getItinerarySelection(itineraryId: string): Promise<ItinerarySelection> {
  const res = await axios.get(`${BASE}/itin/itinerary/${encodeURIComponent(itineraryId)}`, {
    timeout: 20000,
    headers: {
      accept: 'application/json',
      'app-agent': 'DESKTOP',
      'preferred-language': 'en',
      x_traffic_channel: 'ct_scrapper',
      'user-agent': UA,
    },
  })
  const d = res.data ?? {}
  const sc = d.searchCriteria ?? {}
  const flight = (d.flights ?? [])[0] ?? {}
  const segs: any[] = flight.segments ?? []
  const fares: any[] = d.fares ?? []
  const selFare = fares.find((f) => f?.selected) ?? fares[0] ?? {}

  const segments = segs.map((s) => ({
    flightNumber: code(s.airline, s.flightNumber),
    departureTime: normTime(s.formattedDepartDateTime || s.departDateTime),
  }))
  const flightNumbers = segments.map((s) => s.flightNumber)
  const first = segs[0] ?? {}
  const last = segs[segs.length - 1] ?? {}

  const selectedFlight: SelectedFlight = {
    airline: first.airlineName ?? first.airline ?? 'Unknown',
    flightNumber: flightNumbers[0] ?? '',
    flightNumbers,
    departureTime: normTime(first.formattedDepartDateTime || first.departDateTime),
    arrivalTime: normTime(last.formattedArrivalDateTime || last.arrivalDateTime),
    segments,
    stops: typeof flight.stopCount === 'number' ? flight.stopCount : Math.max(0, segs.length - 1),
    duration: fmtDurationFromSeconds(flight.totalDuration),
    priceAED: Math.round(Number(selFare.price) || 0),
  }

  const searchParams: SearchParams = {
    origin: sc.from ?? first.departAirportIata ?? '',
    destination: sc.to ?? last.arrivalAirportIata ?? '',
    departureDate: String(sc.departDate ?? '').slice(0, 10),
    adults: sc.paxInfo?.adults ?? 1,
    children: sc.paxInfo?.children ?? 0,
    infants: sc.paxInfo?.infants ?? 0,
    cabinClass: cabinFor(first.cabinType),
  }

  log(
    'itinerary',
    `${itineraryId} → ${searchParams.origin}→${searchParams.destination} ${searchParams.departureDate} | ${selectedFlight.airline} ${flightNumbers.join(',')} AED ${selectedFlight.priceAED}`,
  )
  return { searchParams, selectedFlight }
}
