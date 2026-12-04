import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Archive, Printer, StickyNote, Wallet, X } from 'lucide-react'
import type { OrderDetail, OrderStatus } from '@/lib/types'
import { customerTypeLabel, formatDateTime, paidStatusLabel, paymentLabel, peso, serviceTypeLabel } from '@/lib/format'
import { shelfParts } from '@/lib/orderDetail'
import { statusStyle } from '@/lib/statusStyle'
import { cn } from '@/shared/cn'
import { Button, CustomerCell, ErrorNote, Spinner, StatusBadge } from '@/shared/ui'
import { fetchOrderHistory, type OrderHistory } from './api'

interface OrderDetailPanelProps {
  /** The order to show, or null when the panel is closed. Taken from the list, so it updates live. */
  order: OrderDetail | null
  onClose: () => void
  onPrint: (order: OrderDetail) => void
  onPay: (order: OrderDetail) => void
  /** Opens the shelf dialog. Left out where shelves cannot be changed (the Orders page). */
  onShelf?: (order: OrderDetail) => void
}

/** Everything about one order in a panel that slides in from the right: progress, money, payments and cycles. */
export function OrderDetailPanel({ order, onClose, onPrint, onPay, onShelf }: OrderDetailPanelProps) {
  const open = order !== null
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    closeRef.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {order && (
        <motion.div className="fixed inset-0 z-40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} aria-hidden />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-panel-title"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="order-panel-title" className="font-mono text-base font-semibold text-slate-900">
                  {order.code}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">Received {formatDateTime(order.createdAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={order.status} />
                <button
                  ref={closeRef}
                  type="button"
                  onClick={onClose}
                  className="inline-flex size-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Close order details"
                >
                  <X className="size-4" />
                </button>
              </div>
            </header>
            <PanelBody key={order.id} order={order} onShelf={onShelf} />
            <footer className="grid grid-cols-2 gap-3 border-t border-slate-200 px-5 py-4">
              <Button variant="outline" icon={<Printer className="size-4" />} onClick={() => onPrint(order)}>
                Print receipt
              </Button>
              <Button variant="success" icon={<Wallet className="size-4" />} disabled={order.balance <= 0} onClick={() => onPay(order)}>
                {order.balance > 0 ? `Collect ${peso(order.balance)}` : 'Fully paid'}
              </Button>
            </footer>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function PanelBody({ order, onShelf }: { order: OrderDetail; onShelf?: (order: OrderDetail) => void }) {
  const [history, setHistory] = useState<OrderHistory | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Reload when the order changes in the list (a payment, a status move) so the panel never shows stale history.
  useEffect(() => {
    let cancelled = false
    fetchOrderHistory(order.id)
      .then((h) => !cancelled && setHistory(h))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [order.id, order.status, order.amountPaid])

  const addonsTotal = order.addons.reduce((sum, a) => sum + a.price, 0)

  return (
    <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
      <section aria-label="Customer" className="flex items-center justify-between gap-3">
        <CustomerCell name={order.customerName} phone={order.customerPhone} fallback={customerTypeLabel[order.customerType]} />
        <span className="text-xs text-slate-500">{customerTypeLabel[order.customerType]}</span>
      </section>

      <Storage order={order} onShelf={onShelf} />

      <section aria-labelledby="progress-heading">
        <h3 id="progress-heading" className="mb-3 text-sm font-medium text-slate-900">
          Progress
        </h3>
        <Progress order={order} history={history} />
      </section>

      <section aria-labelledby="order-heading">
        <h3 id="order-heading" className="mb-2 text-sm font-medium text-slate-900">
          Order
        </h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <Item label="Service" value={serviceTypeLabel[order.serviceType]} />
          <Item label="Weight" value={`${order.weightKg} kg at ${peso(order.pricePerKg)}/kg`} />
          <Item label="Washer" value={order.machineLabel ?? 'Not assigned'} />
          <Item label="Cashier" value={order.cashierName} />
          {history?.notes && <Item label="Notes" value={history.notes} />}
        </dl>
      </section>

      <section aria-labelledby="money-heading">
        <h3 id="money-heading" className="mb-2 text-sm font-medium text-slate-900">
          Amount
        </h3>
        <dl className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-sm">
          <Line label="Wash" value={peso(order.subtotal)} />
          {order.addons.map((a) => (
            <Line key={a.name} label={a.name} value={peso(a.price)} />
          ))}
          {order.storageCharge > 0 && <Line label="Storage charge" value={peso(order.storageCharge)} />}
          <Line label="Amount due" value={peso(order.total + order.storageCharge)} strong border />
          <Line label="Paid" value={peso(order.amountPaid)} />
          <Line
            label={order.balance > 0 ? `Balance (${paidStatusLabel(order).toLowerCase()})` : 'Balance'}
            value={peso(order.balance)}
            strong
            tone={order.balance > 0 ? 'text-red-700' : 'text-green-700'}
          />
        </dl>
        {addonsTotal > 0 && <p className="mt-1.5 text-xs text-slate-500">Add-ons: {peso(addonsTotal)}</p>}
      </section>

      <ErrorNote message={error} />
      {!history && !error && <Spinner className="mx-auto" />}

      {history && (
        <>
          <section aria-labelledby="payments-heading">
            <h3 id="payments-heading" className="mb-2 text-sm font-medium text-slate-900">
              Payments
            </h3>
            {history.payments.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing paid yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                {history.payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block font-medium text-slate-900">{p.qrName ? `QR · ${p.qrName}` : paymentLabel(p.method)}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {formatDateTime(p.createdAt)}
                        {p.receivedBy ? `, by ${p.receivedBy}` : ''}
                        {p.referenceNo ? `, ref ${p.referenceNo}` : ''}
                      </span>
                    </span>
                    <span className="font-medium tabular-nums">{peso(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {history.machineUses.length > 0 && (
            <section aria-labelledby="cycles-heading">
              <h3 id="cycles-heading" className="mb-2 text-sm font-medium text-slate-900">
                Machine cycles
              </h3>
              <ul className="space-y-1 text-sm">
                {history.machineUses.map((u) => (
                  <li key={u.id} className="flex justify-between gap-3">
                    <span>
                      {u.cycle === 'wash' ? 'Wash' : 'Dry'} on {u.machine}
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatDateTime(u.startedAt)}
                      {u.endedAt ? ` to ${formatDateTime(u.endedAt)}` : ', running'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}

const steps: { status: OrderStatus; label: string }[] = [
  { status: 'pending', label: 'Received' },
  { status: 'washing', label: 'Washing' },
  { status: 'drying', label: 'Drying' },
  { status: 'done', label: 'Ready' },
  { status: 'claimed', label: 'Claimed' },
]

/** Received, Washing, Drying, Ready, Claimed, each with the time it happened when the database has it. */
function Progress({ order, history }: { order: OrderDetail; history: OrderHistory | null }) {
  const current = steps.findIndex((s) => s.status === order.status)
  const firstOf = (cycle: 'wash' | 'dry') => history?.machineUses.find((u) => u.cycle === cycle)?.startedAt ?? null
  const when: Record<OrderStatus, string | null> = {
    pending: order.createdAt,
    washing: firstOf('wash'),
    drying: firstOf('dry'),
    done: history?.readyAt ?? null,
    claimed: history?.claimedAt ?? null,
  }

  return (
    <ol className="space-y-0">
      {steps.map((s, i) => {
        const reached = i <= current
        return (
          <li key={s.status} className="relative flex gap-3 pb-3 last:pb-0">
            {i < steps.length - 1 && (
              <span className={cn('absolute top-4 left-[7px] h-full w-0.5', i < current ? 'bg-slate-300' : 'bg-slate-100')} aria-hidden />
            )}
            <span
              className={cn(
                'relative mt-0.5 size-4 shrink-0 rounded-full border-2 border-white ring-1',
                reached ? cn(statusStyle[s.status].dot, 'ring-transparent') : 'bg-white ring-slate-300',
              )}
              aria-hidden
            />
            <span className="flex flex-1 justify-between gap-3 text-sm">
              <span className={cn(i === current ? 'font-semibold text-slate-900' : reached ? 'text-slate-700' : 'text-slate-500')}>
                {s.label}
                {i === current && <span className="sr-only"> (current)</span>}
              </span>
              <span className="text-xs text-slate-500">{reached && when[s.status] ? formatDateTime(when[s.status]!) : ''}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-900">{value}</dd>
    </div>
  )
}

function Line({ label, value, strong, border, tone }: { label: string; value: string; strong?: boolean; border?: boolean; tone?: string }) {
  return (
    <div className={cn('flex justify-between gap-3', border && 'border-t border-slate-200 pt-1.5', strong && 'font-medium')}>
      <dt className="text-slate-600">{label}</dt>
      <dd className={cn('tabular-nums', tone)}>{value}</dd>
    </div>
  )
}

/** Where the bag is and the note the cashier wrote, shown in full. */
function Storage({ order, onShelf }: { order: OrderDetail; onShelf?: (order: OrderDetail) => void }) {
  const { place, note } = shelfParts(order)
  const stored = place !== null || note !== null
  if (!stored && !onShelf) return null
  return (
    <section aria-labelledby="storage-heading" className="rounded-xl border border-blue-100 bg-blue-50/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="storage-heading" className="text-xs font-medium tracking-wide text-blue-800 uppercase">
            Storage
          </h3>
          <p className="mt-1 flex items-center gap-2 text-base font-semibold text-slate-900">
            <Archive className="size-4 shrink-0 text-blue-700" aria-hidden />
            {place ?? (stored ? 'No bin chosen' : 'Not on a shelf yet')}
          </p>
        </div>
        {onShelf && (
          <Button size="sm" variant="outline" onClick={() => onShelf(order)}>
            {stored ? 'Change shelf' : 'Put on shelf'}
          </Button>
        )}
      </div>
      {note && (
        <figure className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <figcaption className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
            <StickyNote className="size-3.5" aria-hidden /> Note
          </figcaption>
          <blockquote className="mt-1 text-sm whitespace-pre-wrap break-words text-slate-900">{note}</blockquote>
        </figure>
      )}
    </section>
  )
}
