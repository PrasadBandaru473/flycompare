import { useState, useCallback } from 'react'
import { searchFlights } from '../lib/api'
import type { FlightResult, Platform, SearchParams } from '../lib/types'

interface State {
  loading: boolean
  error: string | null
  flights: FlightResult[]
}

export function useFlightSearch() {
  const [state, setState] = useState<State>({ loading: false, error: null, flights: [] })

  const search = useCallback(async (platform: Platform, params: SearchParams) => {
    setState({ loading: true, error: null, flights: [] })
    try {
      const res = await searchFlights(platform, params)
      setState({ loading: false, error: null, flights: res.flights ?? [] })
      return res.flights ?? []
    } catch (err: any) {
      setState({ loading: false, error: err?.message ?? 'Search failed', flights: [] })
      return []
    }
  }, [])

  return { ...state, search }
}
