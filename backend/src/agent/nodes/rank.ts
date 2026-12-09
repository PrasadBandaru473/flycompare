import type { AgentStateType, ScrapeResult, RankedPrice } from '../state'

// Injects the Cleartrip/Flyin baseline price, sorts successful AED prices,
// and tags the cheapest. Failed scrapes are kept (rank 999) so the UI can show
// them honestly rather than hiding them.
export async function rank(state: AgentStateType) {
  const cleartripBaseline: ScrapeResult = {
    competitorId: 'cleartrip',
    competitorName: state.platform === 'flyin' ? 'Flyin.com' : 'Cleartrip.ae',
    priceRaw: state.selectedFlight.priceAED,
    currency: 'AED',
    priceAED: state.selectedFlight.priceAED,
    airline: state.selectedFlight.airline,
    stops: state.selectedFlight.stops,
    duration: state.selectedFlight.duration,
    url: '',
    status: 'success',
    scrapedAt: new Date().toISOString(),
  }

  const all = [...state.scrapeResults, cleartripBaseline]

  const ok = all
    .filter((r) => r.status === 'success' && r.priceAED != null)
    .sort((a, b) => (a.priceAED ?? Infinity) - (b.priceAED ?? Infinity))
  const bad = all.filter((r) => !(r.status === 'success' && r.priceAED != null))

  const rankedPrices: RankedPrice[] = [
    ...ok.map((r, i) => ({
      ...r,
      rank: i + 1,
      isBestPrice: i === 0,
      isCleartripPrice: r.competitorId === 'cleartrip',
    })),
    ...bad.map((r) => ({
      ...r,
      rank: 999,
      priceAED: null,
      isBestPrice: false,
      isCleartripPrice: r.competitorId === 'cleartrip',
    })),
  ]

  return { rankedPrices }
}
