import type { CompareRow } from '../hooks/useCompare'
import BestPriceBadge from './BestPriceBadge'
import { openExternal } from '../plugins/bridge'

function leftIcon(row: CompareRow): string {
  if (row.isCleartripPrice) return '🏠'
  if (row.status === 'fetching') return '⏳'
  if (row.status === 'success') return '✈️'
  return '⚠️'
}

function statusLabel(row: CompareRow): string {
  switch (row.status) {
    case 'fetching':
      return 'Fetching…'
    case 'blocked':
      return 'Blocked'
    case 'timeout':
      return 'Timed out'
    case 'parse_error':
    case 'unavailable':
      return 'Unavailable'
    default:
      return ''
  }
}

export default function PriceCard({ row }: { row: CompareRow }) {
  const tappable = !row.isCleartripPrice && !!row.url && row.status === 'success'
  const showPrice = row.status === 'success' && row.priceAED != null

  return (
    <button
      type="button"
      disabled={!tappable}
      onClick={() => tappable && openExternal(row.url)}
      className={
        'flex w-full items-center justify-between rounded-xl px-3 py-3 text-left ' +
        (row.isBestPrice ? 'bg-emerald-500/10 ring-1 ring-emerald-400/40' : 'bg-slate-800/60')
      }
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="text-lg">{leftIcon(row)}</span>
        <div className="min-w-0">
          <div className="flex items-center">
            <span className="truncate font-semibold text-white">{row.competitorName}</span>
            {row.isBestPrice && <BestPriceBadge />}
          </div>
          <div className="truncate text-xs text-slate-400">
            {showPrice
              ? [row.airline, row.duration, row.stops != null ? (row.stops === 0 ? 'Nonstop' : `${row.stops} stop`) : null]
                  .filter(Boolean)
                  .join(' · ')
              : statusLabel(row)}
          </div>
        </div>
      </div>

      <div className="shrink-0 text-right">
        {showPrice ? (
          <span className="text-base font-bold text-white">AED {row.priceAED!.toLocaleString()}</span>
        ) : row.status === 'fetching' ? (
          <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-slate-500 border-t-transparent" />
        ) : (
          <span className="text-xs text-slate-500">—</span>
        )}
      </div>
    </button>
  )
}
