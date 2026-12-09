import type { Competitor } from '../types'
import { fetchAlmosaferOffer } from '../api/almosaferApi'

export const almosafer: Competitor = {
  id: 'almosafer',
  name: 'Almosafer',
  enabled: true,
  // Fallback currency; the API returns SAR (ignores requested currency) and each
  // offer carries the actual returned currency, which is what we convert from.
  currency: 'SAR',
  buildSearchUrl: (p) =>
    `https://www.almosafer.com/en/flights/${p.origin}-${p.destination}/` +
    `${p.departureDate}/Economy/${Math.max(1, p.adults)}Adult`,
  // Real prices via Almosafer's JSON API (no browser/Cloudflare). See almosaferApi.ts.
  fetchOffer: fetchAlmosaferOffer,
}
