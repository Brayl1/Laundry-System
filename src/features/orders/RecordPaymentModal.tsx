import { useState } from 'react'
import { Banknote, QrCode } from 'lucide-react'
import type { OrderDetail, PaymentMethod } from '@/lib/types'
import { paidStatusLabel, peso } from '@/lib/format'
import { Button, ErrorNote, Input, Modal, SelectCard } from '@/shared/ui'
import { QrPicker } from '@/features/payments/QrPicker'
import { recordPayment } from './api'

interface RecordPaymentModalProps {
  order: OrderDetail | null
  onClose: () => void
  onSaved: () => void
}

/** Takes a later or part payment on an order that still has a balance (BR18, BR19). */
export function RecordPaymentModal({ order, onClose, onSaved }: RecordPaymentModalProps) {
  return (
    <Modal open={order !== null} onClose={onClose} title={order ? `Payment for ${order.code}` : 'Payment'}>
      {order && <PaymentForm key={order.id} order={order} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  )
}

function PaymentForm({ order, onClose, onSaved }: { order: OrderDetail; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState(order.balance.toFixed(2))
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [qrId, setQrId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const value = Math.round(Number(amount) * 100) / 100
  const valid = Number.isFinite(value) && value > 0 && value <= order.balance

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await recordPayment(order.id, value, method, reference, method === 'qr' ? qrId : null)
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the payment')
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-2 text-center text-sm">
        {[
          ['Total', peso(order.total)],
          ['Paid', peso(order.amountPaid)],
          ['Balance', peso(order.balance)],
        ].map(([label, v]) => (
          <div key={label} className="rounded-lg bg-slate-50 p-2">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-slate-500">This order is {paidStatusLabel(order).toLowerCase()}.</p>

      <Input label="Amount (PHP)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-3">
        <SelectCard group="pay-later" icon={<Banknote />} label="Cash" selected={method === 'cash'} onSelect={() => setMethod('cash')} />
        <SelectCard group="pay-later" icon={<QrCode />} label="QR Code" hint="Customer scans" selected={method === 'qr'} onSelect={() => setMethod('qr')} />
      </div>
      {method === 'qr' && (
        <>
          <QrPicker value={qrId} onChange={setQrId} />
          <Input label="Reference no. (optional)" maxLength={50} value={reference} onChange={(e) => setReference(e.target.value)} />
        </>
      )}
      <ErrorNote message={error} />

      <div className="grid grid-cols-2 gap-3 pt-1">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="success" loading={saving} disabled={!valid} onClick={save}>
          Record payment
        </Button>
      </div>
    </div>
  )
}
