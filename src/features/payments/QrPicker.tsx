import { useEffect } from 'react'
import { useLoad } from '@/shared/hooks/useLoad'
import { cn } from '@/shared/cn'
import { fetchActiveQrAccounts } from './qr'

interface QrPickerProps {
  /** The chosen QR code's id. */
  value: string | null
  onChange: (id: string | null) => void
  /** Smaller picture, for tight spaces such as the touch till. */
  compact?: boolean
}

/**
 * Shown when the cashier chooses QR. Lists the shop's active QR codes (set up under Payment QR), picks the first one
 * by default, and shows the chosen code large enough for the customer to scan from the counter.
 */
export function QrPicker({ value, onChange, compact }: QrPickerProps) {
  const { data: accounts, error } = useLoad(fetchActiveQrAccounts)
  const chosen = accounts?.find((a) => a.id === value) ?? null

  // Pick the first code when none is chosen yet, or when the chosen one was turned off.
  useEffect(() => {
    if (!accounts) return
    if (accounts.length === 0) {
      if (value !== null) onChange(null)
    } else if (!accounts.some((a) => a.id === value)) {
      onChange(accounts[0].id)
    }
  }, [accounts, value, onChange])

  if (error) return <p className="text-xs text-red-700">Could not load the QR codes: {error}</p>
  if (!accounts) return <p className="text-xs text-slate-500">Loading QR codes…</p>
  if (accounts.length === 0) {
    return (
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
        No QR codes yet. An admin can add the shop's GCash or Maya QR under <strong>Payment QR</strong>.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {accounts.length > 1 && (
        <div role="radiogroup" aria-label="QR code the customer scans" className="flex flex-wrap gap-2">
          {accounts.map((a) => (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={a.id === value}
              onClick={() => onChange(a.id)}
              className={cn(
                'min-h-10 rounded-full border-2 px-4 text-sm font-medium',
                a.id === value ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-700 hover:border-slate-300',
              )}
            >
              {a.name}
            </button>
          ))}
        </div>
      )}
      {chosen && (
        <figure className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-3">
          <img
            src={chosen.imageUrl}
            alt={`${chosen.name} QR code`}
            className={cn('aspect-square w-full object-contain', compact ? 'max-w-40' : 'max-w-56')}
          />
          <figcaption className="mt-2 text-sm font-medium text-slate-800">Scan to pay · {chosen.name}</figcaption>
        </figure>
      )}
    </div>
  )
}
