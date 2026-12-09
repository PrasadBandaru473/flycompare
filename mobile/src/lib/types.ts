// Shapes mirror the backend (flycompare/backend/src/cleartrip/types.ts + agent/state.ts).
export type Platform = 'cleartrip' | 'flyin'
export type CabinClass = 'economy' | 'business' | 'first'

export interface SearchParams {
  origin: string
  destination: string
  departureDate: string // YYYY-MM-DD
  returnDate?: string
  adults: number
  children: number
  infants: number
  cabinClass: CabinClass
}

export interface FlightSegmentLite {
  flightNumber: string
  departureTime: string
  arrivalTime: string
  origin: string
  destination: string
}

export interface FlightResult {
  id: string
  airline: string
  flightNumber: string
  flightNumbers?: string[]
  segments?: FlightSegmentLite[]
  origin: string
  destination: string
  departureTime: string
  arrivalTime: string
  duration: string
  stops: number
  priceAED: number
  cabinClass: CabinClass
  platform: Platform
}

export interface SearchResponse {
  flights: FlightResult[]
  searchId: string
  searchedAt: string
}

export type ScrapeStatus = 'success' | 'blocked' | 'timeout' | 'parse_error' | 'unavailable'

// One competitor row as it streams in (already AED-normalized on success).
export interface ScrapeResult {
  competitorId: string
  competitorName: string
  priceRaw: number | null
  currency: string
  priceAED: number | null
  airline: string | null
  stops: number | null
  duration: string | null
  url: string
  status: ScrapeStatus
  scrapedAt: string
}

export interface RankedPrice extends ScrapeResult {
  rank: number
  isBestPrice: boolean
  isCleartripPrice: boolean
}

// What we send to /api/compare as the selected (baseline) flight.
export interface SelectedFlight {
  airline: string
  flightNumber: string
  flightNumbers?: string[]
  departureTime?: string
  arrivalTime?: string
  segments?: Array<{ flightNumber: string; departureTime?: string }>
  priceAED: number
  stops: number
  duration: string
}
