import { useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import SearchPage from './pages/SearchPage'
import ResultsPage from './pages/ResultsPage'
import ItineraryPage from './pages/ItineraryPage'
import ComparePage from './pages/ComparePage'
import { startCleartripApp } from './native/compareController'

export default function App() {
  const native = Capacitor.isNativePlatform()

  useEffect(() => {
    if (native) startCleartripApp()
  }, [native])

  // On a device, the app IS cleartrip.ae (opened in a full-screen WebView with our
  // injected Compare overlay). This shell webview sits underneath and just runs the
  // controller. On the web, we can't inject into a third-party origin, so we serve
  // our own Search → Results → Itinerary → Compare UI against the same backend.
  if (native) {
    return (
      <div className="flex min-h-full items-center justify-center text-slate-500">
        Opening Cleartrip…
      </div>
    )
  }

  return (
    <Routes>
      <Route path="/" element={<SearchPage />} />
      <Route path="/results" element={<ResultsPage />} />
      <Route path="/itinerary" element={<ItineraryPage />} />
      <Route path="/compare" element={<ComparePage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
