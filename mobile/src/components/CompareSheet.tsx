import { useMemo } from 'react'
import type { CompareRow } from '../hooks/useCompare'
import PriceCard from './PriceCard'

// Order: priced rows cheapest-first, then still-fetching, then unavailable.
function sortRows(rows: CompareRow[]): CompareRow[] {
  const rank = (r: CompareRow) =>
    r.status === 'success' && r.priceAED != null ? 0 : r.status === 'fetching' ? 1 : 2
  return [...rows].sort((a, b) => {
    const ra = rank(a)
    const rb = rank(b)
    if (ra !== rb) return ra - rb
    if (ra === 0) return (a.priceAED ?? 0) - (b.priceAED ?? 0)
    return 0
  })
}

export default function CompareSheet({
  open,
  rows,
  streaming,
  error,
  lastUpdated,
  onClose,
}: {
  open: boolean
  rows: CompareRow[]
  streaming: boolean
  error: string | null
  lastUpdated: Date | null
  onClose: () => void
}) {
  const sorted = useMemo(() => sortRows(rows), [rows])
  const updated = lastUpdated
    ? lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <div
      className={'fixed inset-0 z-40 transition ' + (open ? 'pointer-events-auto' : 'pointer-events-none')}
      aria-hidden={!open}
    >
      {/* backdrop */}
      <div
        onClick={onClose}
        className={'absolute inset-0 bg-black/50 transition-opacity ' + (open ? 'opacity-100' : 'opacity-0')}
      />
      {/* sheet */}
      <div
        className={
          'absolute inset-x-0 bottom-0 rounded-t-3xl bg-slate-900 shadow-2xl transition-transform duration-300 safe-bottom ' +
          (open ? 'translate-y-0' : 'translate-y-full')
        }
      >
        <div className="mx-auto mt-3 h-1.5 w-12 rounded-full bg-slate-600" />
        <div className="flex items-center justify-between px-5 pb-2 pt-3">
          <h2 className="text-lg font-bold text-white">
            {streaming ? 'Comparing prices…' : 'Price comparison'}
          </h2>
          <button onClick={onClose} className="text-slate-400 text-sm">
            Close
          </button>
        </div>

        {error && (
          <div className="mx-5 mb-2 rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-300">
            {error}
          </div>
        )}

        <div className="max-h-[60vh] space-y-2 overflow-y-auto px-4 pb-2">
          {sorted.map((r) => (
            <PriceCard key={r.competitorId} row={r} />
          ))}
        </div>

        <div className="px-5 pb-5 pt-2 text-[11px] text-slate-500">
          Prices are indicative.{updated ? ` Last updated: ${updated}` : streaming ? ' Fetching live…' : ''}
        </div>
      </div>
    </div>
  )
}
