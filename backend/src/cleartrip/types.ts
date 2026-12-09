// Single normalised flight shape the UI consumes.
// Raw Cleartrip/Flyin vendor schemas are mapped to this in client.ts;
// the UI never sees vendor-specific shapes.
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
  flightNumbers?: string[] // full path, e.g. ["GF-547","GF-64"] — used to match competitors
  segments?: FlightSegmentLite[] // per-segment detail for precise matching
  origin: string
  destination: string
  departureTime: string // "08:00"
  arrivalTime: string // "12:30"
  duration: string // "4h 30m"
  stops: number
  priceAED: number
  cabinClass: 'economy' | 'business' | 'first'
  platform: 'cleartrip' | 'flyin'
}

export interface SearchResponse {
  flights: FlightResult[]
  searchId: string
  searchedAt: string // ISO
}

// A fuller itinerary view (used by ItineraryPage in mobile).
export interface Itinerary extends FlightResult {
  segments: Segment[]
  baggage?: string
  refundable?: boolean
}

export interface Segment {
  airline: string
  flightNumber: string
  origin: string
  destination: string
  departureTime: string
  arrivalTime: string
  duration: string
}
