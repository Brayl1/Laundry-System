import { useState } from 'react'
import type { OrderDetail, PaymentMethod } from '@/lib/types'
import { peso } from '@/lib/format'
import { orderBalance } from '@/lib/orderDetail'
import { Button, ErrorNote, Input, Modal } from '@/shared/ui'
import { cn } from '@/shared/cn'
import { QrPicker } from './QrPicker'

interface PaymentModalProps {
  order: OrderDetail | null
  /** True when the dialog opened because the customer is collecting the laundry. */
  atPickup: boolean
  onClose: () => void
  onPay: (order: OrderDetail, amount: number, method: PaymentMethod, referenceNo: string, qrAccountId: string | null) => Promise<void>
  /** Hand the laundry over without paying. The balance stays on the order (BR21). */
  onReleaseUnpaid: (order: OrderDetail) => void
}

/** Records a later payment on an order: the storage charge at pickup, or any balance still owed (BR18 to BR21). */
export function PaymentModal({ order, atPickup, onClose, onPay, onReleaseUnpaid }: PaymentModalProps) {
  return (
    <Modal open={order !== null} onClose={onClose} title={atPickup ? 'Payment before pickup' : 'Record a payment'} className="max-w-md">
      {order && <PaymentForm order={order} atPickup={atPickup} onClose={onClose} onPay={onPay} onReleaseUnpaid={onReleaseUnpaid} />}
    </Modal>
  )
}

function PaymentForm({ order, atPickup, onClose, onPay, onReleaseUnpaid }: Omit<PaymentModalProps, 'order'> & { order: OrderDetail }) {
  const balance = orderBalance(order)
  // At pickup the box starts empty so a payment is never recorded by accident.
  const [amount, setAmount] = useState(atPickup ? '' : balance.toFixed(2))
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [qrId, setQrId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // At pickup the cashier chooses on purpose: the customer pays now, or the balance goes on their credit.
  // Only a returning customer has an account to keep a balance on; a walk-in pays before taking the laundry.
  const canOwe = order.customerType === 'returning' && order.customerName !== null
  const [when, setWhen] = useState<'now' | 'later'>('now')
  const firstName = order.customerName?.split(' ')[0] ?? 'the customer'

  const value = Number(amount)
  const valid = Number.isFinite(value) && value > 0 && value <= balance

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await onPay(order, value, method, reference, method === 'qr' ? qrId : null)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the payment')
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        <span className="font-medium text-slate-900">{order.customerName ?? 'Walk-in'}</span>, #{order.code.slice(-4)}
      </p>

      <dl className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-slate-600">Price</dt>
          <dd className="tabular-nums">{peso(order.total)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-600">Storage charge</dt>
          <dd className="tabular-nums">{peso(order.storageCharge)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-600">Paid so far</dt>
          <dd className="tabular-nums">{peso(order.amountPaid)}</dd>
        </div>
        <div className="flex justify-between border-t border-slate-200 pt-1.5 font-medium">
          <dt>Balance due</dt>
          <dd className="tabular-nums">{peso(balance)}</dd>
        </div>
      </dl>

      {atPickup && (
        <div role="radiogroup" aria-label="When the customer pays" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          {(
            [
              ['now', 'Pays now'],
              ['later', 'Pay later (credit)'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={when === k}
              disabled={k === 'later' && !canOwe}
              onClick={() => setWhen(k)}
              className={cn(
                'min-h-10 rounded-md text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40',
                when === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {atPickup && !canOwe && <p className="-mt-2 text-xs text-slate-500">Walk-ins pay before pickup. Pick a returning customer at the counter to allow credit.</p>}

      {atPickup && when === 'later' ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            {firstName} takes the laundry now. <strong>{peso(balance)}</strong> is added to their balance and shows in the{' '}
            <strong>Credit Ledger</strong>, where it can be paid later.
          </p>
          <Button variant="blue" fullWidth onClick={() => onReleaseUnpaid(order)}>
            Hand over · add {peso(balance)} to credit
          </Button>
        </div>
      ) : (
        <>
      <Input label="Amount (PHP)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {atPickup && (
        <button type="button" onClick={() => setAmount(balance.toFixed(2))} className="-mt-2 min-h-10 text-left text-sm font-medium text-blue-700 hover:underline">
          Fill in the full balance ({peso(balance)})
        </button>
      )}

      <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2">
        {(['cash', 'qr'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={method === m}
            onClick={() => setMethod(m)}
            className={cn(
              'min-h-11 rounded-xl border-2 text-sm font-medium',
              method === m ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-700 hover:border-slate-300',
            )}
          >
            {m === 'cash' ? 'Cash' : 'QR'}
          </button>
        ))}
      </div>
      {method === 'qr' && (
        <>
          <QrPicker value={qrId} onChange={setQrId} />
          <Input label="Reference no. (optional)" maxLength={50} value={reference} onChange={(e) => setReference(e.target.value)} />
        </>
      )}

      {value > balance && <p className="text-xs text-red-700">The amount is more than the balance due.</p>}
      {atPickup && canOwe && valid && value < balance && (
        <p className="text-xs text-slate-600">
          The other {peso(Math.round((balance - value) * 100) / 100)} stays on {firstName}'s balance in the Credit Ledger.
        </p>
      )}
      <ErrorNote message={error} />

      <div className="grid gap-2 pt-1">
        <Button variant="success" loading={saving} disabled={!valid} onClick={save}>
          {atPickup ? `Record ${valid ? peso(value) : 'payment'}` : 'Save payment'}
        </Button>
      </div>
        </>
      )}
    </div>
  )
}
