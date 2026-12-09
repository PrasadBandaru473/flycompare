import { browser } from '../../browser/adapter'
import { parseWithGemini } from './parseWithGemini'
import { toAED } from '../../fx/rates'
import { log, warn } from '../../log'
import type { AgentStateType, ScrapeResult } from '../state'

const JITTER = () => Math.random() * 1500 + 300 // 300–1800ms polite delay

// Real data only. A competitor resolves a price one of two ways:
//   1. fetchOffer  — the competitor's own JSON API (e.g. Almosafer)
//   2. browser + Gemini — render the page and extract (for sites that allow it)
// Anything that fails degrades to a graceful status (unavailable/blocked/timeout).
// There is no mock path: a competitor with no working source shows "Unavailable",
// never a fabricated number.
export async function scrapeCompetitor(state: AgentStateType) {
  const { currentCompetitor: c, searchParams, selectedFlight } = state
  if (!c) return { scrapeResults: [] }

  // Identity of the user's selected flight, so the competitor returns the SAME
  // flight (like-for-like), not its cheapest unrelated fare.
  const match = selectedFlight
    ? {
        flightNumbers:
          selectedFlight.flightNumbers ??
          (selectedFlight.flightNumber ? [selectedFlight.flightNumber] : undefined),
        departureTime: selectedFlight.departureTime,
        arrivalTime: selectedFlight.arrivalTime,
        stops: selectedFlight.stops,
        segments: selectedFlight.segments,
      }
    : undefined

  const url = c.buildSearchUrl(searchParams)
  const result: ScrapeResult = {
    competitorId: c.id,
    competitorName: c.name,
    priceRaw: null,
    currency: c.currency,
    priceAED: null,
    airline: null,
    stops: null,
    duration: null,
    url,
    status: 'unavailable',
    scrapedAt: new Date().toISOString(),
  }

  // 1) Real API path (preferred).
  if (c.fetchOffer) {
    log('scrape', `${c.id}: fetching via API (match=${match?.flightNumbers?.join(',') ?? 'cheapest'})`)
    try {
      const offer = await c.fetchOffer(searchParams, match)
      if (offer && offer.price > 0) {
        const cur = offer.currency ?? c.currency
        result.priceRaw = offer.price
        result.currency = cur
        result.airline = offer.airline
        result.stops = offer.stops
        result.duration = offer.duration
        result.priceAED = toAED(offer.price, cur) // convert from the actual returned currency
        result.status = 'success'
        log('scrape', `${c.id}: ✓ ${offer.airline} ${offer.flightNumbers?.join(',') ?? ''} ${offer.price} ${cur} → AED ${result.priceAED}`)
      } else {
        result.status = 'unavailable'
        warn('scrape', `${c.id}: no matching flight → unavailable`)
      }
    } catch (err: any) {
      if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) result.status = 'timeout'
      else if (String(err.response?.status) === '403' || err.message?.includes('blocked')) result.status = 'blocked'
      else result.status = 'unavailable'
      warn('scrape', `${c.id}: ${result.status} (${err?.message})`)
    }
    return { scrapeResults: [result] }
  }

  // 2) Real browser scrape + Gemini extraction.
  log('scrape', `${c.id}: browser scrape ${url}`)
  await new Promise((r) => setTimeout(r, JITTER()))
  try {
    const html = await browser.scrapeUrl(url, { timeoutMs: 12000 })
    const parsed = await parseWithGemini(html, searchParams, c)
    if (parsed) {
      result.priceRaw = parsed.price
      result.airline = parsed.airline
      result.stops = parsed.stops
      result.duration = parsed.duration
      result.priceAED = toAED(parsed.price, c.currency)
      result.status = 'success'
      log('scrape', `${c.id}: ✓ scraped AED ${result.priceAED}`)
    } else {
      result.status = 'parse_error'
      warn('scrape', `${c.id}: parse_error (no fare found in page)`)
    }
  } catch (err: any) {
    if (err.code === 'ECONNABORTED' || err.message?.includes('timeout')) result.status = 'timeout'
    else if (err.message?.includes('403') || err.message?.includes('blocked')) result.status = 'blocked'
    else result.status = 'unavailable'
    warn('scrape', `${c.id}: ${result.status} (${err?.message})`)
  }

  return { scrapeResults: [result] }
}
