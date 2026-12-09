import type { Competitor } from '../types'

export const goibibo: Competitor = {
  id: 'goibibo',
  name: 'Goibibo',
  // No real data source yet — disabled so we never show mock data.
  enabled: false,
  currency: 'INR',
  buildSearchUrl: (p) =>
    `https://www.goibibo.com/flights/search/?source=${p.origin}` +
    `&destination=${p.destination}&dateofdeparture=${p.departureDate.replace(/-/g, '')}` +
    `&adults=${p.adults}&children=${p.children}&infants=${p.infants}` +
    `&cabin=${p.cabinClass}`,
}
