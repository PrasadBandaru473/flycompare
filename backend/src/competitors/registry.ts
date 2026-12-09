// Competitor registry — decoupled from the agent graph.
// To add a competitor: create one object in sites/ and add it to COMPETITORS below.
// The graph fans out over enabled competitors automatically; nothing else changes.

import type { Competitor, SearchParams } from './types'
import { wego } from './sites/wego'
import { almosafer } from './sites/almosafer'
import { almatar } from './sites/almatar'
import { goibibo } from './sites/goibibo'

export type { Competitor, SearchParams, ParsedOffer, FlightMatch } from './types'

export const COMPETITORS: Competitor[] = [almosafer, almatar, wego, goibibo]

export function enabledCompetitors(): Competitor[] {
  return COMPETITORS.filter((c) => c.enabled)
}

export function getCompetitor(id: string): Competitor | undefined {
  return COMPETITORS.find((c) => c.id === id)
}
