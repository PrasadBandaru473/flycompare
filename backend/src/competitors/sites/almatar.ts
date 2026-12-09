import type { Competitor } from '../types'
import { fetchAlmatarOffer } from '../api/almatarApi'

export const almatar: Competitor = {
  id: 'almatar',
  name: 'Almatar',
  enabled: true,
  // Fallback currency; the API returns SAR and each offer carries the actual
  // returned currency, which is what we convert from.
  currency: 'SAR',
  buildSearchUrl: (p) =>
    `https://almatar.com/en/flights/list/?origin=${p.origin}&destination=${p.destination}` +
    `&connection=OneWay&class=Economy&adult=${Math.max(1, p.adults)}`,
  // Real prices via Almatar's JSON+SSE API (no browser). See almatarApi.ts.
  fetchOffer: fetchAlmatarOffer,
}
