import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import { useCompare } from '../hooks/useCompare'
import CompareSheet from '../components/CompareSheet'

// Landing for the WebView flow: we have a Cleartrip itinerary id; resolve it to
// the selected flight and stream the comparison, shown in the bottom sheet.
export default function ComparePage() {
  const nav = useNavigate()
  const { compareItineraryId, platform } = useApp()
  const { rows, phase, error, lastUpdated, compareByItinerary, stop } = useCompare()
  const started = useRef(false)

  useEffect(() => {
    if (!compareItineraryId) {
      nav('/', { replace: true })
      return
    }
    if (!started.current) {
      started.current = true
      compareByItinerary(compareItineraryId, platform)
    }
    return () => stop()
  }, [compareItineraryId, platform, compareByItinerary, stop, nav])

  return (
    <div className="safe-top mx-auto min-h-full max-w-md px-5">
      <header className="flex items-center gap-3 py-4">
        <button onClick={() => nav('/')} className="text-slate-400">←</button>
        <div className="font-bold text-white">Comparing your selected flight</div>
      </header>
      <p className="text-sm text-slate-400">
        Pulled from your Cleartrip itinerary. Competitor prices are matched to the same flight.
      </p>
      <CompareSheet
        open
        rows={rows}
        streaming={phase === 'streaming'}
        error={error}
        lastUpdated={lastUpdated}
        onClose={() => nav('/')}
      />
    </div>
  )
}
