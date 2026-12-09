import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { searchFlights } from '../cleartrip/client'
import { getItinerarySelection } from '../cleartrip/itineraryApi'
import { enabledCompetitors } from '../competitors/registry'
import { log, warn } from '../log'
import type { SearchParams } from '../competitors/registry'
import type { SearchResponse } from '../cleartrip/types'

export const searchRouter = Router()

// Lets the mobile app seed the compare sheet with the competitors that are
// actually enabled (so it never shows rows we can't fill).
searchRouter.get('/competitors', (_req, res) => {
  res.json({ competitors: enabledCompetitors().map((c) => ({ id: c.id, name: c.name })) })
})

// Resolve the selected flight from a Cleartrip itinerary id (used by the WebView
// flow: read itinId from the URL → get the authoritative selected flight).
searchRouter.get('/itinerary/:id', async (req: Request, res: Response) => {
  try {
    const sel = await getItinerarySelection(String(req.params.id))
    res.json(sel)
  } catch (err: any) {
    warn('itinerary', `resolve failed: ${err?.message}`)
    res.status(502).json({ error: err?.message ?? 'failed to resolve itinerary' })
  }
})

// GET /api/search?origin=DXB&destination=BOM&date=2025-08-15
//   &adults=1&children=0&infants=0&cabin=economy&platform=cleartrip
searchRouter.get('/search', async (req: Request, res: Response) => {
  try {
    const q = req.query
    const platform = q.platform === 'flyin' ? 'flyin' : 'cleartrip'
    const cabin = ['economy', 'business', 'first'].includes(String(q.cabin))
      ? (String(q.cabin) as SearchParams['cabinClass'])
      : 'economy'

    const origin = String(q.origin ?? '').trim().toUpperCase()
    const destination = String(q.destination ?? '').trim().toUpperCase()
    const date = String(q.date ?? '').trim()

    if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination)) {
      return res.status(400).json({ error: 'origin and destination must be 3-letter IATA codes' })
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    }

    const params: SearchParams = {
      origin,
      destination,
      departureDate: date,
      adults: Math.max(1, Number(q.adults) || 1),
      children: Math.max(0, Number(q.children) || 0),
      infants: Math.max(0, Number(q.infants) || 0),
      cabinClass: cabin,
    }

    log('search', `${platform} ${params.origin}→${params.destination} ${params.departureDate} ${params.cabinClass} x${params.adults}`)
    const flights = await searchFlights(params, platform)
    log('search', `${platform}: ${flights.length} flights${flights.length ? ` (cheapest AED ${flights[0].priceAED})` : ''}`)
    const body: SearchResponse = {
      flights,
      searchId: randomUUID(),
      searchedAt: new Date().toISOString(),
    }
    res.json(body)
  } catch (err: any) {
    warn('search', `failed: ${err?.message}`)
    res.status(500).json({ error: err?.message ?? 'search failed' })
  }
})
