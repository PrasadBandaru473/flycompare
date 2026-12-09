// Match the user's SELECTED flight against a competitor's itineraries, like-for-like.
//
// Flight number alone is ambiguous (same-airline nonstops; connections that reuse
// a number with different layovers/times), so we match on flight number AND timing.
// Ladder, most-specific first:
//   1) full itinerary signature — same ordered (flightNumber @ departureTime) for
//      every segment. Strongest: same flights, same times → same itinerary.
//   2) same flight-number SET + matching departure time (and arrival time when both
//      sides report it). Handles single- or multi-leg where per-segment times align.
//   3) same flight-number SET (same search date ⇒ same physical flights).
//   4) same airline + departure time + stop count (when numbers don't parse alike).
//   5) no match → null → competitor shows "Unavailable".
// Among a matched pool, take the cheapest (covers fare families).
import type { ParsedOffer } from './types'
import { warn } from '../log'

export interface SegmentRef {
  flightNumber: string
  departureTime?: string // "HH:MM"
}

export interface FlightMatch {
  flightNumbers?: string[]
  departureTime?: string // first segment, "HH:MM"
  arrivalTime?: string // last segment, "HH:MM"
  stops?: number
  segments?: SegmentRef[] // ordered, per-segment
}

export interface Candidate {
  flightNumbers?: string[]
  departureTime?: string
  arrivalTime?: string
  stops?: number
  segments?: SegmentRef[]
  offer: ParsedOffer
}

// Normalize a flight number for comparison: uppercase, strip non-alphanumerics
// so "GF-541" (Cleartrip), "GF 541", and "WY612" (wego, no dash) all compare equal.
function normFn(fn: string): string {
  return String(fn).replace(/[^a-z0-9]/gi, '').toUpperCase()
}

// Canonicalize a time to 24h "HH:MM" from any of: ISO ("…T02:10:00"),
// 12h ("2:10 AM", "11:50 PM"), or 24h ("23:50", "9:05"). Returns '' if unknown.
// Almosafer reports 12h while Cleartrip reports 24h — this makes them comparable.
export function normTime(t?: string): string {
  if (!t) return ''
  const s = String(t).trim()
  const iso = s.match(/T(\d{1,2}):(\d{2})/)
  if (iso) return `${iso[1].padStart(2, '0')}:${iso[2]}`
  const m12 = s.match(/^(\d{1,2}):(\d{2})\s*([AaPp])\.?[Mm]?\.?$/)
  if (m12) {
    let h = parseInt(m12[1], 10) % 12
    if (/[Pp]/.test(m12[3])) h += 12
    return `${String(h).padStart(2, '0')}:${m12[2]}`
  }
  const m24 = s.match(/^(\d{1,2}):(\d{2})$/)
  if (m24) return `${m24[1].padStart(2, '0')}:${m24[2]}`
  return ''
}
function airlineCode(fns?: string[]): string | null {
  const f = fns?.[0]
  if (!f) return null
  const raw = String(f).trim().toUpperCase()
  if (raw.includes('-')) return raw.split('-')[0].replace(/[^A-Z0-9]/g, '') || null
  return normFn(f).slice(0, 2) || null // IATA carrier code is 2 chars: WY, EK, 6E, F3…
}
function normSet(fns?: string[]): string[] {
  return (fns ?? []).map(normFn).sort()
}
function sameSet(a: string[], b: string[]): boolean {
  return a.length > 0 && a.length === b.length && a.every((v, i) => v === b[i])
}
// Per-segment signature; null if any segment lacks a usable departure time.
// Times are normalized to 24h so 12h/24h/ISO inputs compare equal.
function signature(segs?: SegmentRef[]): string | null {
  if (!segs || !segs.length) return null
  const parts = segs.map((s) => {
    const t = normTime(s.departureTime)
    return s.flightNumber && t ? `${normFn(s.flightNumber)}@${t}` : null
  })
  return parts.some((p) => p === null) ? null : parts.join('|')
}
function cheapest(pool: Candidate[]): ParsedOffer | null {
  if (!pool.length) return null
  return pool.reduce((best, c) => (c.offer.price < best.offer.price ? c : best)).offer
}
function hasContext(m?: FlightMatch): m is FlightMatch {
  return !!m && !!(m.flightNumbers?.length || m.segments?.length || m.departureTime || m.stops != null)
}

export function pickMatch(match: FlightMatch | undefined, candidates: Candidate[]): ParsedOffer | null {
  if (!candidates.length) return null
  if (!hasContext(match)) return cheapest(candidates) // no selection → cheapest

  // 1) full itinerary signature (flight numbers + per-segment departure times)
  const selSig = signature(match.segments)
  if (selSig) {
    const pool = candidates.filter((c) => signature(c.segments) === selSig)
    if (pool.length) return cheapest(pool)
  }

  const selFns = normSet(match.flightNumbers)

  // 2) same flight-number set + departure (and arrival when both report it)
  if (selFns.length) {
    const pool = candidates.filter((c) => {
      if (!sameSet(selFns, normSet(c.flightNumbers))) return false
      if (match.departureTime && c.departureTime && normTime(match.departureTime) !== normTime(c.departureTime)) return false
      if (match.arrivalTime && c.arrivalTime && normTime(match.arrivalTime) !== normTime(c.arrivalTime)) return false
      return true
    })
    if (pool.length) return cheapest(pool)
  }

  // 3) same flight-number set (same date ⇒ same flights)
  if (selFns.length) {
    const pool = candidates.filter((c) => sameSet(selFns, normSet(c.flightNumbers)))
    if (pool.length) return cheapest(pool)
  }

  // 4) airline + departure time + stops (numbers didn't parse alike)
  const selCode = airlineCode(match.flightNumbers) ?? airlineCode(match.segments?.map((s) => s.flightNumber))
  if (selCode && match.departureTime) {
    const pool = candidates.filter(
      (c) =>
        (airlineCode(c.flightNumbers) ?? airlineCode(c.segments?.map((s) => s.flightNumber))) === selCode &&
        normTime(c.departureTime) === normTime(match.departureTime) &&
        (match.stops == null || c.stops === match.stops),
    )
    if (pool.length) return cheapest(pool)
  }

  // No like-for-like match. Log WHY: the selected flight signature vs a sample of
  // what the competitor actually returned, so we can see if the flight is simply
  // absent vs a flight-number/time mismatch.
  warn(
    'match',
    `no match — selected fns=[${selFns.join(',') || '?'}] dep=${normTime(match.departureTime) || '?'} arr=${normTime(match.arrivalTime) || '?'} stops=${match.stops ?? '?'} | ${candidates.length} candidates, sample: ` +
      candidates
        .slice(0, 8)
        .map(
          (c) =>
            `${airlineCode(c.flightNumbers) ?? '?'}:${normSet(c.flightNumbers).join('+') || '?'}@${normTime(c.departureTime) || '?'}/${c.stops ?? '?'}st`,
        )
        .join('  '),
  )
  return null
}
