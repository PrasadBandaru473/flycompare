import type { AgentStateType } from '../state'
import type { SearchParams } from '../../competitors/registry'

const IATA = /^[A-Z]{3}$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const CABINS = ['economy', 'business', 'first'] as const

// Validate + normalise search params before fan-out. Throws on invalid input
// so the route can return a clean error rather than scraping garbage.
export async function extractParams(state: AgentStateType) {
  const p = state.searchParams
  if (!p) throw new Error('searchParams missing')

  const origin = String(p.origin ?? '').trim().toUpperCase()
  const destination = String(p.destination ?? '').trim().toUpperCase()

  if (!IATA.test(origin)) throw new Error(`Invalid origin IATA: "${p.origin}"`)
  if (!IATA.test(destination)) throw new Error(`Invalid destination IATA: "${p.destination}"`)
  if (origin === destination) throw new Error('origin and destination must differ')
  if (!ISO_DATE.test(p.departureDate)) throw new Error(`Invalid departureDate: "${p.departureDate}"`)
  if (p.returnDate && !ISO_DATE.test(p.returnDate)) {
    throw new Error(`Invalid returnDate: "${p.returnDate}"`)
  }

  const cabinClass = CABINS.includes(p.cabinClass) ? p.cabinClass : 'economy'

  const normalised: SearchParams = {
    origin,
    destination,
    departureDate: p.departureDate,
    returnDate: p.returnDate,
    adults: Math.max(1, Number(p.adults) || 1),
    children: Math.max(0, Number(p.children) || 0),
    infants: Math.max(0, Number(p.infants) || 0),
    cabinClass,
  }

  return { searchParams: normalised }
}
