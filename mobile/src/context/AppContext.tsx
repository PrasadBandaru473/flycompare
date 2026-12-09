import { createContext, useContext, useState, type ReactNode } from 'react'
import type { FlightResult, Platform, SearchParams } from '../lib/types'

interface AppState {
  platform: Platform
  setPlatform: (p: Platform) => void
  searchParams: SearchParams | null
  setSearchParams: (p: SearchParams) => void
  results: FlightResult[]
  setResults: (f: FlightResult[]) => void
  selectedFlight: FlightResult | null
  setSelectedFlight: (f: FlightResult | null) => void
  // Itinerary id captured from the cleartrip.ae WebView flow.
  compareItineraryId: string | null
  setCompareItineraryId: (id: string | null) => void
}

const Ctx = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [platform, setPlatform] = useState<Platform>('cleartrip')
  const [searchParams, setSearchParams] = useState<SearchParams | null>(null)
  const [results, setResults] = useState<FlightResult[]>([])
  const [selectedFlight, setSelectedFlight] = useState<FlightResult | null>(null)
  const [compareItineraryId, setCompareItineraryId] = useState<string | null>(null)

  return (
    <Ctx.Provider
      value={{
        platform,
        setPlatform,
        searchParams,
        setSearchParams,
        results,
        setResults,
        selectedFlight,
        setSelectedFlight,
        compareItineraryId,
        setCompareItineraryId,
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp must be used within AppProvider')
  return v
}
