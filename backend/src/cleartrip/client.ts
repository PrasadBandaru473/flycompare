// Cleartrip / Flyin flight search — REAL data only (no mock).
// cleartrip.ae's jsonV3 endpoint powers both Cleartrip and Flyin. Errors and
// empty results propagate to the route, which surfaces them to the client.
import type { SearchParams } from '../competitors/registry'
import type { FlightResult } from './types'
import { searchCleartrip } from './cleartripApi'

type Platform = 'cleartrip' | 'flyin'

export async function searchFlights(
  params: SearchParams,
  platform: Platform,
): Promise<FlightResult[]> {
  const { flights } = await searchCleartrip(params, platform)
  return flights
}
