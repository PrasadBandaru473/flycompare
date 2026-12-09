import type { Platform, SearchParams, SearchResponse, SelectedFlight } from './types'

export const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ||
  'http://localhost:3001'

export const COMPARE_URL = `${API_BASE}/api/compare`

// Which competitors are actually enabled on the backend (so the compare sheet
// seeds only rows it can fill). Falls back to an empty list on error.
export async function getCompetitors(): Promise<Array<{ id: string; name: string }>> {
  try {
    const res = await fetch(`${API_BASE}/api/competitors`, { headers: { Accept: 'application/json' } })
    if (!res.ok) return []
    const data = await res.json()
    return Array.isArray(data?.competitors) ? data.competitors : []
  } catch {
    return []
  }
}

// Resolve a Cleartrip itinerary id → the selected flight + search params
// (backend calls cleartrip.ae /itin/itinerary/{id} server-side).
export async function getItinerary(
  itineraryId: string,
): Promise<{ searchParams: SearchParams; selectedFlight: SelectedFlight }> {
  const res = await fetch(`${API_BASE}/api/itinerary/${encodeURIComponent(itineraryId)}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    const b = await res.json().catch(() => ({}))
    throw new Error(b?.error || `Could not load itinerary (${res.status})`)
  }
  return res.json()
}

export async function searchFlights(
  platform: Platform,
  params: SearchParams,
): Promise<SearchResponse> {
  const qs = new URLSearchParams({
    origin: params.origin,
    destination: params.destination,
    date: params.departureDate,
    adults: String(params.adults),
    children: String(params.children),
    infants: String(params.infants),
    cabin: params.cabinClass,
    platform,
  })
  const res = await fetch(`${API_BASE}/api/search?${qs.toString()}`, {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body?.error || `Search failed (${res.status})`)
  }
  return res.json()
}
