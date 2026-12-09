import type { FlightMatch } from './match'

export interface SearchParams {
  origin: string // IATA e.g. "DXB"
  destination: string // IATA e.g. "BOM"
  departureDate: string // YYYY-MM-DD
  returnDate?: string // YYYY-MM-DD or undefined for one-way
  adults: number
  children: number
  infants: number
  cabinClass: 'economy' | 'business' | 'first'
}

// A parsed flight offer in the competitor's native currency.
// Same shape whether it came from Gemini (browser scrape) or a direct API.
export interface ParsedOffer {
  price: number // amount in `currency` (or the competitor's native currency if unset)
  currency?: string // the currency the API actually returned (so FX is correct even
  //                   if a requested currency wasn't honored)
  airline: string
  stops: number
  duration: string
  flightNumbers?: string[] // which itinerary this offer is for (for transparency)
}

// FlightMatch + SegmentRef live in ./match (re-exported here for convenience).
export type { FlightMatch, SegmentRef } from './match'

export interface Competitor {
  id: string // unique slug, e.g. "wego"
  name: string // display name
  enabled: boolean // toggle without deleting
  buildSearchUrl: (params: SearchParams) => string
  currency: string // native currency of site prices

  // Optional: fetch an offer directly from the competitor's own API (native
  // currency). When `match` is given, return the fare for the SAME flight the
  // user selected (like-for-like); without it, the cheapest. Returns null if the
  // competitor doesn't carry the selected itinerary. When present, the scrape
  // node uses this instead of the browser+Gemini path.
  fetchOffer?: (params: SearchParams, match?: FlightMatch) => Promise<ParsedOffer | null>
}
