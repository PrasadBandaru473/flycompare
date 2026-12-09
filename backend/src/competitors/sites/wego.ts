import type { Competitor } from '../types'
import { fetchWegoOffer } from '../api/wegoApi'

export const wego: Competitor = {
  id: 'wego',
  name: 'Wego',
  // Real cold source: sa.wego.com metasearch (create-search + poll results) works
  // server-side with no cookies/cf_clearance (verified 2026-06-17). Prices in SAR.
  enabled: true,
  currency: 'SAR',
  buildSearchUrl: (p) =>
    `https://sa.wego.com/en/flights/${p.origin}/${p.destination}/` +
    `${p.departureDate}?adults=${p.adults}&cabin=${p.cabinClass}`,
  fetchOffer: fetchWegoOffer,
}
