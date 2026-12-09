import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useCompare } from '../hooks/useCompare'
import CompareSheet from '../components/CompareSheet'
import { openExternal } from '../plugins/bridge'
import { API_BASE } from '../lib/api'
import type { SelectedFlight } from '../lib/types'

export default function ItineraryPage() {
  const nav = useNavigate()
  const { selectedFlight, searchParams, platform } = useApp()
  const { rows, phase, error, lastUpdated, compare, stop } = useCompare()
  const [sheetOpen, setSheetOpen] = useState(false)

  useEffect(() => {
    if (!selectedFlight || !searchParams) nav('/', { replace: true })
    return () => stop()
  }, [selectedFlight, searchParams, nav, stop])

  if (!selectedFlight || !searchParams) return null
  const f = selectedFlight
  const stopsLabel = f.stops === 0 ? 'Nonstop' : `${f.stops} stop${f.stops > 1 ? 's' : ''}`

  function onCompare() {
    const selected: SelectedFlight = {
      airline: f.airline,
      flightNumber: f.flightNumber,
      flightNumbers: f.flightNumbers ?? (f.flightNumber ? [f.flightNumber] : undefined),
      departureTime: f.departureTime,
      arrivalTime: f.arrivalTime,
      segments: f.segments?.map((s) => ({ flightNumber: s.flightNumber, departureTime: s.departureTime })),
      priceAED: f.priceAED,
      stops: f.stops,
      duration: f.duration,
    }
    setSheetOpen(true)
    compare(searchParams!, selected, platform)
  }

  function onBook() {
    const site = platform === 'flyin' ? 'https://www.flyin.com' : 'https://www.cleartrip.ae'
    openExternal(site)
  }

  return (
    <div className="safe-top mx-auto max-w-md px-5 pb-32">
      <header className="flex items-center gap-3 py-4">
        <button onClick={() => nav('/results')} className="text-slate-400">←</button>
        <div className="font-bold text-white">Itinerary</div>
      </header>

      <div className="rounded-2xl bg-slate-800/70 p-5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold text-white">{f.airline}</div>
            <div className="text-xs text-slate-400">{(f.flightNumbers ?? [f.flightNumber]).join(' · ')}</div>
          </div>
          <div className="text-right">
            <div className="text-2xl font-extrabold text-white">AED {f.priceAED.toLocaleString()}</div>
            <div className="text-xs text-slate-400 capitalize">{f.cabinClass}</div>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between">
          <div className="text-center">
            <div className="text-2xl font-bold text-white">{f.departureTime}</div>
            <div className="text-sm text-slate-400">{f.origin}</div>
          </div>
          <div className="flex flex-1 flex-col items-center px-3 text-[11px] text-slate-400">
            <span>{f.duration}</span>
            <span className="my-1 h-px w-full bg-slate-600" />
            <span>{stopsLabel}</span>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-white">{f.arrivalTime}</div>
            <div className="text-sm text-slate-400">{f.destination}</div>
          </div>
        </div>
      </div>

      <p className="mt-4 px-1 text-xs text-slate-500">
        Tap “Compare prices” to check this flight against other sites in real time. Connected to {API_BASE}.
      </p>

      {/* fixed footer */}
      <div className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-800 bg-slate-900/95 px-5 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-md gap-3">
          <button
            onClick={onBook}
            className="flex-1 rounded-full border border-slate-600 py-3 text-sm font-semibold text-white"
          >
            Book on {platform === 'flyin' ? 'Flyin' : 'Cleartrip'}
          </button>
          <button
            onClick={onCompare}
            className="flex-1 rounded-full bg-brand py-3 text-sm font-semibold text-white shadow-lg"
          >
            🔍 Compare prices
          </button>
        </div>
      </div>

      <CompareSheet
        open={sheetOpen}
        rows={rows}
        streaming={phase === 'streaming'}
        error={error}
        lastUpdated={lastUpdated}
        onClose={() => {
          setSheetOpen(false)
          stop()
        }}
      />
    </div>
  )
}
