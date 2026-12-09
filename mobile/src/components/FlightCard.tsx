import type { FlightResult } from '../lib/types'

export default function FlightCard({
  flight,
  onSelect,
}: {
  flight: FlightResult
  onSelect: (f: FlightResult) => void
}) {
  const stopsLabel = flight.stops === 0 ? 'Nonstop' : `${flight.stops} stop${flight.stops > 1 ? 's' : ''}`
  return (
    <button
      type="button"
      onClick={() => onSelect(flight)}
      className="w-full rounded-2xl bg-slate-800/70 p-4 text-left active:scale-[0.99] transition-transform"
    >
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <div className="font-semibold text-white">{flight.airline}</div>
          <div className="text-xs text-slate-400">{flight.flightNumber}</div>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold text-white">AED {flight.priceAED.toLocaleString()}</div>
          <div className="text-xs text-slate-400">{flight.cabinClass}</div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between text-sm">
        <div className="text-white">
          <span className="font-semibold">{flight.departureTime}</span>
          <span className="mx-1 text-slate-500">{flight.origin}</span>
        </div>
        <div className="flex flex-col items-center text-[11px] text-slate-400">
          <span>{flight.duration}</span>
          <span className="my-0.5 h-px w-16 bg-slate-600" />
          <span>{stopsLabel}</span>
        </div>
        <div className="text-white">
          <span className="text-slate-500 mr-1">{flight.destination}</span>
          <span className="font-semibold">{flight.arrivalTime}</span>
        </div>
      </div>
    </button>
  )
}
