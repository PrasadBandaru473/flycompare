import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useFlightSearch } from '../hooks/useFlightSearch'
import PlatformToggle from '../components/PlatformToggle'
import type { CabinClass, SearchParams } from '../lib/types'

function defaultDate(): string {
  const d = new Date()
  d.setMonth(d.getMonth() + 2) // ~2 months out
  return d.toISOString().slice(0, 10)
}

function Stepper({ label, value, onChange, min = 0 }: { label: string; value: number; onChange: (v: number) => void; min?: number }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-slate-800 px-3 py-2">
      <span className="text-sm text-slate-300">{label}</span>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} className="h-7 w-7 rounded-full bg-slate-700 text-white">−</button>
        <span className="w-5 text-center text-white">{value}</span>
        <button type="button" onClick={() => onChange(value + 1)} className="h-7 w-7 rounded-full bg-slate-700 text-white">+</button>
      </div>
    </div>
  )
}

export default function SearchPage() {
  const nav = useNavigate()
  const { platform, setPlatform, setSearchParams, setResults, setSelectedFlight } = useApp()
  const { loading, error, search } = useFlightSearch()

  const [origin, setOrigin] = useState('DXB')
  const [destination, setDestination] = useState('BOM')
  const [date, setDate] = useState(defaultDate())
  const [cabin, setCabin] = useState<CabinClass>('economy')
  const [adults, setAdults] = useState(1)
  const [children, setChildren] = useState(0)
  const [infants, setInfants] = useState(0)

  const valid = /^[A-Za-z]{3}$/.test(origin) && /^[A-Za-z]{3}$/.test(destination) && origin.toUpperCase() !== destination.toUpperCase() && !!date

  async function onSearch() {
    const params: SearchParams = {
      origin: origin.toUpperCase(),
      destination: destination.toUpperCase(),
      departureDate: date,
      adults,
      children,
      infants,
      cabinClass: cabin,
    }
    setSearchParams(params)
    setSelectedFlight(null)
    const flights = await search(platform, params)
    setResults(flights)
    nav('/results')
  }

  return (
    <div className="safe-top mx-auto max-w-md px-5 pb-10">
      <header className="py-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-white">
          Fly<span className="text-brand">Compare</span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">Search, then compare prices across sites — live.</p>
      </header>

      <PlatformToggle value={platform} onChange={setPlatform} />

      <div className="mt-5 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs text-slate-400">From (IATA)</label>
            <input value={origin} onChange={(e) => setOrigin(e.target.value.toUpperCase())} maxLength={3}
              className="w-full rounded-xl bg-slate-800 px-3 py-3 uppercase tracking-widest text-white outline-none" />
          </div>
          <div>
            <label className="mb-1 block text-xs text-slate-400">To (IATA)</label>
            <input value={destination} onChange={(e) => setDestination(e.target.value.toUpperCase())} maxLength={3}
              className="w-full rounded-xl bg-slate-800 px-3 py-3 uppercase tracking-widest text-white outline-none" />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-400">Departure</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-xl bg-slate-800 px-3 py-3 text-white outline-none" />
        </div>

        <div>
          <label className="mb-1 block text-xs text-slate-400">Cabin</label>
          <select value={cabin} onChange={(e) => setCabin(e.target.value as CabinClass)}
            className="w-full rounded-xl bg-slate-800 px-3 py-3 text-white outline-none">
            <option value="economy">Economy</option>
            <option value="business">Business</option>
            <option value="first">First</option>
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Stepper label="Adults" value={adults} onChange={setAdults} min={1} />
          <Stepper label="Children" value={children} onChange={setChildren} />
          <Stepper label="Infants" value={infants} onChange={setInfants} />
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-amber-400">{error}</p>}

      <button
        type="button"
        disabled={!valid || loading}
        onClick={onSearch}
        className="mt-6 w-full rounded-full bg-brand py-4 text-base font-semibold text-white shadow-lg disabled:opacity-50"
      >
        {loading ? 'Searching…' : 'Search Flights'}
      </button>
    </div>
  )
}
