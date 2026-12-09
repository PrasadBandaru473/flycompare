import { Annotation } from '@langchain/langgraph'
import type { Competitor, SearchParams } from '../competitors/registry'

export interface SelectedFlight {
  airline: string
  flightNumber: string
  priceAED: number
  stops: number
  duration: string
  // Identity used to match the SAME flight on competitors. flightNumbers is the
  // full path (e.g. ["GF-547","GF-64"]); times are "HH:MM"; segments carry
  // per-leg (flightNumber + departureTime) so connections match precisely.
  flightNumbers?: string[]
  departureTime?: string
  arrivalTime?: string
  segments?: Array<{ flightNumber: string; departureTime?: string }>
}

export interface ScrapeResult {
  competitorId: string
  competitorName: string
  priceRaw: number | null // native currency
  currency: string
  priceAED: number | null // normalized in the scrape node
  airline: string | null
  stops: number | null
  duration: string | null
  url: string
  status: 'success' | 'blocked' | 'timeout' | 'parse_error' | 'unavailable'
  scrapedAt: string // ISO timestamp
}

export interface RankedPrice extends ScrapeResult {
  rank: number
  isBestPrice: boolean
  isCleartripPrice: boolean
}

export const AgentState = Annotation.Root({
  // Input
  searchParams: Annotation<SearchParams>(),
  selectedFlight: Annotation<SelectedFlight>(),
  platform: Annotation<'cleartrip' | 'flyin'>(),

  // Per-branch fan-out payload (declared so Send() is type-safe and survives).
  currentCompetitor: Annotation<Competitor | undefined>(),

  // Intermediate — each scrape returns an already-AED-normalized result.
  scrapeResults: Annotation<ScrapeResult[]>({
    reducer: (a, b) => [...(a ?? []), ...b], // fan-in reducer
    default: () => [],
  }),

  // Output
  rankedPrices: Annotation<RankedPrice[]>(),
  error: Annotation<string | null>(),
})

export type AgentStateType = typeof AgentState.State
