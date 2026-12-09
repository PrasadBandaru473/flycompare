import { useCallback, useRef, useState } from 'react'
import { fetchEventSource } from '@microsoft/fetch-event-source'
import { COMPARE_URL, getCompetitors, getItinerary } from '../lib/api'
import type { Platform, RankedPrice, ScrapeResult, ScrapeStatus, SearchParams, SelectedFlight } from '../lib/types'

export interface CompareRow {
  competitorId: string
  competitorName: string
  priceAED: number | null
  airline: string | null
  stops: number | null
  duration: string | null
  url: string
  status: 'fetching' | ScrapeStatus
  isBestPrice: boolean
  isCleartripPrice: boolean
}

type Phase = 'idle' | 'streaming' | 'done' | 'error'

// Assign 🏆 to the current cheapest successful AED price (client-side running min).
function withBest(rows: CompareRow[]): CompareRow[] {
  let bestId: string | null = null
  let bestPrice = Infinity
  for (const r of rows) {
    if (r.status === 'success' && r.priceAED != null && r.priceAED < bestPrice) {
      bestPrice = r.priceAED
      bestId = r.competitorId
    }
  }
  return rows.map((r) => ({ ...r, isBestPrice: r.competitorId === bestId }))
}

function baselineRow(selected: SelectedFlight, platform: Platform): CompareRow {
  return {
    competitorId: 'cleartrip',
    competitorName: platform === 'flyin' ? 'Flyin.com' : 'Cleartrip.ae',
    priceAED: selected.priceAED,
    airline: selected.airline,
    stops: selected.stops,
    duration: selected.duration,
    url: '',
    status: 'success',
    isBestPrice: false,
    isCleartripPrice: true,
  }
}

function seedRows(
  selected: SelectedFlight,
  platform: Platform,
  competitorList: Array<{ id: string; name: string }>,
): CompareRow[] {
  const competitors: CompareRow[] = competitorList.map((c) => ({
    competitorId: c.id,
    competitorName: c.name,
    priceAED: null,
    airline: null,
    stops: null,
    duration: null,
    url: '',
    status: 'fetching',
    isBestPrice: false,
    isCleartripPrice: false,
  }))
  return withBest([baselineRow(selected, platform), ...competitors])
}

function fromScrape(r: ScrapeResult): CompareRow {
  return {
    competitorId: r.competitorId,
    competitorName: r.competitorName,
    priceAED: r.priceAED,
    airline: r.airline,
    stops: r.stops,
    duration: r.duration,
    url: r.url,
    status: r.status,
    isBestPrice: false,
    isCleartripPrice: r.competitorId === 'cleartrip',
  }
}

export function useCompare() {
  const [rows, setRows] = useState<CompareRow[]>([])
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const ctrl = useRef<AbortController | null>(null)

  const stop = useCallback(() => {
    ctrl.current?.abort()
    ctrl.current = null
  }, [])

  const compare = useCallback(
    async (searchParams: SearchParams, selectedFlight: SelectedFlight, platform: Platform) => {
      stop()
      const controller = new AbortController()
      ctrl.current = controller
      setError(null)
      setPhase('streaming')
      const competitorList = await getCompetitors()
      setRows(seedRows(selectedFlight, platform, competitorList))

      try {
        await fetchEventSource(COMPARE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({ searchParams, selectedFlight, platform }),
          signal: controller.signal,
          openWhenHidden: true,
          async onopen(res) {
            if (!res.ok) throw new Error(`Comparison failed (${res.status})`)
          },
          onmessage(ev) {
            if (!ev.data) return
            if (ev.event === 'competitor_result') {
              const r = JSON.parse(ev.data) as ScrapeResult
              setRows((prev) => {
                const next = prev.some((x) => x.competitorId === r.competitorId)
                  ? prev.map((x) => (x.competitorId === r.competitorId ? fromScrape(r) : x))
                  : [...prev, fromScrape(r)]
                return withBest(next)
              })
            } else if (ev.event === 'complete') {
              const data = JSON.parse(ev.data) as { rankedPrices: RankedPrice[] }
              const ranked = (data.rankedPrices ?? []).map((r) => ({
                ...fromScrape(r),
                isBestPrice: r.isBestPrice,
                isCleartripPrice: r.isCleartripPrice,
              }))
              if (ranked.length) setRows(ranked)
              setLastUpdated(new Date())
              setPhase('done')
              controller.abort() // authoritative result received — stop the stream
              ctrl.current = null
            } else if (ev.event === 'error') {
              const data = JSON.parse(ev.data) as { message?: string }
              setError(data.message ?? 'Comparison error')
            }
          },
          onerror(err) {
            // Throw to stop fetch-event-source's auto-retry; surface a toast.
            throw err
          },
        })
      } catch (err: any) {
        if (controller.signal.aborted) return // normal completion
        setError(err?.message ?? 'Comparison unavailable')
        setPhase('error')
      }
    },
    [stop],
  )

  // WebView flow: resolve the Cleartrip itinerary id → selected flight, then compare.
  const compareByItinerary = useCallback(
    async (itineraryId: string, platform: Platform) => {
      stop()
      setError(null)
      setPhase('streaming')
      setRows([])
      let sel
      try {
        sel = await getItinerary(itineraryId)
      } catch (err: any) {
        setError(err?.message ?? 'Could not load itinerary')
        setPhase('error')
        return
      }
      await compare(sel.searchParams, sel.selectedFlight, platform)
    },
    [compare, stop],
  )

  return { rows, phase, error, lastUpdated, compare, compareByItinerary, stop }
}
