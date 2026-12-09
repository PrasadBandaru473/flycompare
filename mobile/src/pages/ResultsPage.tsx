import { useNavigate } from 'react-router-dom'
import { useEffect } from 'react'
import { useApp } from '../context/AppContext'
import FlightCard from '../components/FlightCard'
import type { FlightResult } from '../lib/types'

export default function ResultsPage() {
  const nav = useNavigate()
  const { results, searchParams, platform, setSelectedFlight } = useApp()

  // If we landed here without a search (e.g. refresh), go back home.
  useEffect(() => {
    if (!searchParams) nav('/', { replace: true })
  }, [searchParams, nav])

  function onSelect(f: FlightResult) {
    setSelectedFlight(f)
    nav('/itinerary')
  }

  return (
    <div className="safe-top mx-auto max-w-md px-5 pb-10">
      <header className="flex items-center gap-3 py-4">
        <button onClick={() => nav('/')} className="text-slate-400">←</button>
        <div>
          <div className="font-bold text-white">
            {searchParams?.origin} → {searchParams?.destination}
          </div>
          <div className="text-xs text-slate-400">
            {searchParams?.departureDate} · {platform === 'flyin' ? 'Flyin.com' : 'Cleartrip.ae'} · {results.length} flights
          </div>
        </div>
      </header>

      {results.length === 0 ? (
        <p className="mt-10 text-center text-slate-400">No flights found. Try another route or date.</p>
      ) : (
        <div className="space-y-3">
          {results.map((f) => (
            <FlightCard key={f.id} flight={f} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  )
}
