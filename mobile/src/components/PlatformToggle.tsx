import type { Platform } from '../lib/types'

export default function PlatformToggle({
  value,
  onChange,
}: {
  value: Platform
  onChange: (p: Platform) => void
}) {
  const opts: Array<{ id: Platform; label: string }> = [
    { id: 'cleartrip', label: 'Cleartrip.ae' },
    { id: 'flyin', label: 'Flyin.com' },
  ]
  return (
    <div className="flex rounded-full bg-slate-800 p-1">
      {opts.map((o) => {
        const active = value === o.id
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={
              'flex-1 rounded-full py-2 text-sm font-semibold transition-colors ' +
              (active ? 'bg-brand text-white shadow' : 'text-slate-300')
            }
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
