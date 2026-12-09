import { Router, type Request, type Response } from 'express'
import { getGraph } from '../agent/graph'
import { cacheGet, cacheSet } from '../cache/memoryCache'
import { startTrace } from '../langfuse/instrumentation'
import { getItinerarySelection } from '../cleartrip/itineraryApi'
import { enabledCompetitors } from '../competitors/registry'
import { log, warn } from '../log'
import type { SearchParams } from '../competitors/registry'
import type { RankedPrice, ScrapeResult, SelectedFlight } from '../agent/state'

export const compareRouter = Router()

interface CompareBody {
  // Either provide searchParams + selectedFlight directly…
  searchParams?: SearchParams
  selectedFlight?: SelectedFlight
  // …or just an itineraryId (the WebView flow) and we resolve it from Cleartrip.
  itineraryId?: string
  platform?: 'cleartrip' | 'flyin'
}

interface CachedCompare {
  results: ScrapeResult[]
  rankedPrices: RankedPrice[]
  totalMs: number
}

const REPLAY_MIN = Number(process.env.REPLAY_MIN_MS ?? 600)
const REPLAY_MAX = Number(process.env.REPLAY_MAX_MS ?? 1200)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const replayDelay = () => REPLAY_MIN + Math.random() * Math.max(0, REPLAY_MAX - REPLAY_MIN)

function cacheKey(p: SearchParams, platform: string, sf: SelectedFlight): string {
  // Must include the SELECTED flight: the comparison is now per-flight
  // (like-for-like matching + baseline = the chosen fare), so two different
  // selections on the same route must not share a cache entry.
  const flight =
    (sf.flightNumbers?.join('-') || sf.flightNumber || 'x') + '@' + (sf.departureTime || '') + ':' + sf.priceAED
  return `compare:${platform}:${p.origin}:${p.destination}:${p.departureDate}:${p.cabinClass}:${p.adults}:${flight}`
}

// POST /api/compare — Server-Sent Events stream.
compareRouter.post('/compare', async (req: Request, res: Response) => {
  const body = req.body as CompareBody
  const platform = body.platform === 'flyin' ? 'flyin' : 'cleartrip'

  // --- SSE headers ---
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  res.flushHeaders?.()

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\n`)
    res.write(`data: ${JSON.stringify(data)}\n\n`)
  }

  // Keepalive so iOS doesn't drop the long-lived connection.
  const keepalive = setInterval(() => res.write(':keepalive\n\n'), 15000)
  let closed = false
  // NOTE: listen on res (the response/connection), NOT req. For a POST, req emits
  // 'close' as soon as the request body is fully read — which would falsely mark
  // the client as disconnected before we stream anything. res 'close' is the
  // correct signal for an actual client disconnect.
  res.on('close', () => {
    closed = true
    clearInterval(keepalive)
  })

  const finish = () => {
    clearInterval(keepalive)
    if (!closed) res.end()
  }

  try {
    // Resolve the selected flight: either provided directly, or from an itinerary id.
    let searchParams = body?.searchParams
    let selectedFlight = body?.selectedFlight
    if ((!searchParams || !selectedFlight) && body?.itineraryId) {
      log('compare', `resolving itinerary ${body.itineraryId}…`)
      const sel = await getItinerarySelection(body.itineraryId)
      searchParams = sel.searchParams
      selectedFlight = sel.selectedFlight
    }
    if (!searchParams || !selectedFlight) {
      send('error', { message: 'Provide { itineraryId } or { searchParams, selectedFlight }' })
      return finish()
    }

    const key = cacheKey(searchParams, platform, selectedFlight)
    const sp = searchParams
    log('compare', `${platform} ${sp.origin}→${sp.destination} ${sp.departureDate} | selected ${selectedFlight.airline} ${selectedFlight.flightNumber} AED ${selectedFlight.priceAED}`)

    // --- Cache hit: staggered replay so a warmed route still "appears one by one". ---
    const cached = cacheGet<CachedCompare>(key)
    if (cached) {
      log('compare', `cache HIT — staggered replay of ${cached.results.length} competitor(s)`)
      for (const r of cached.results) {
        if (closed) return finish()
        await sleep(replayDelay())
        send('competitor_result', r)
      }
      send('complete', { rankedPrices: cached.rankedPrices, totalMs: cached.totalMs, cached: true })
      log('compare', 'cache replay complete')
      return finish()
    }
    log('compare', `cache MISS — scraping in parallel: ${enabledCompetitors().map((c) => c.id).join(', ')}`)

    // --- Cache miss: run the graph live and stream updates. ---
    const trace = startTrace('flight_compare', { platform })
    const started = Date.now()
    const collected: ScrapeResult[] = []
    let rankedPrices: RankedPrice[] = []

    const graph = getGraph()
    const stream = await graph.stream(
      {
        searchParams,
        selectedFlight,
        platform,
      },
      { streamMode: 'updates' },
    )

    for await (const chunk of stream as AsyncIterable<Record<string, any>>) {
      if (closed) break
      for (const [node, update] of Object.entries(chunk)) {
        if (!update) continue
        if (Array.isArray(update.scrapeResults)) {
          for (const r of update.scrapeResults as ScrapeResult[]) {
            collected.push(r)
            log('compare', `→ ${r.competitorName}: ${r.status}${r.priceAED != null ? ` AED ${r.priceAED}` : ''}`)
            send('competitor_result', r)
            trace.span(`scrape_${r.competitorId}`, {
              url: r.url,
              status: r.status, // never log priceAED
            }).end()
          }
        }
        if (node === 'rank' && Array.isArray(update.rankedPrices)) {
          rankedPrices = update.rankedPrices as RankedPrice[]
        }
      }
    }

    const totalMs = Date.now() - started

    if (closed) {
      await trace.end()
      return finish()
    }

    // Fallback: if rank update somehow missed, at least surface what we collected.
    if (rankedPrices.length === 0 && collected.length > 0) {
      rankedPrices = collected.map((r, i) => ({
        ...r,
        rank: i + 1,
        isBestPrice: false,
        isCleartripPrice: r.competitorId === 'cleartrip',
      }))
    }

    const best = rankedPrices.find((r) => r.isBestPrice)
    log('compare', `complete in ${totalMs}ms — best: ${best?.competitorName ?? '?'} AED ${best?.priceAED ?? '?'}`)
    send('complete', { rankedPrices, totalMs })

    // Store for staggered replay on subsequent (warmed) requests.
    cacheSet<CachedCompare>(key, { results: collected, rankedPrices, totalMs })

    // Langfuse scores (no price values).
    const total = collected.length
    const success = collected.filter((r) => r.status === 'success').length
    trace.score('scrape_coverage', total ? success / total : 0)
    trace.score('end_to_end_ms', totalMs)
    const ctRank = rankedPrices.find((r) => r.isCleartripPrice)?.rank ?? 0
    if (ctRank) trace.score('cleartrip_rank', ctRank)
    await trace.end()

    finish()
  } catch (err: any) {
    if (!closed) send('error', { message: err?.message ?? 'comparison failed' })
    finish()
  }
})
