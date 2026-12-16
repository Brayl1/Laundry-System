import { useEffect, useState } from 'react'
import type { OrderDetail, PaymentMethod } from '@/lib/types'
import { paymentMethodLabel, peso } from '@/lib/format'
import { db } from '@/lib/untyped'
import { Badge } from '@/shared/ui'

type Paid = Pick<OrderDetail, 'paymentMethod' | 'amountPaid' | 'balance' | 'total' | 'storageCharge' | 'createdAt'>

export interface OrderPayment {
  amount: number
  method: PaymentMethod
  createdAt: string
}

/** A payment saved with the order itself (same moment) was paid at the counter; anything later paid off credit. */
const AT_COUNTER_MS = 60_000

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/**
 * How an order was paid, so the admin sees who paid what: paid at the counter, credit (utang) paid off later,
 * part paid, or not paid yet. With the order's payments, it also says how much was paid at the counter and when the rest came in.
 */
export function paymentState(o: Paid, payments?: OrderPayment[]) {
  const due = o.total + o.storageCharge
  const created = new Date(o.createdAt).getTime()
  const later = (payments ?? []).filter((p) => new Date(p.createdAt).getTime() - created > AT_COUNTER_MS)
  const laterPaid = later.reduce((s, p) => s + p.amount, 0)
  const counterPaid = Math.max(0, o.amountPaid - laterPaid)
  const lastPaid = later.at(-1)

  if (o.balance <= 0) {
    // Settled. It was credit if part of it came in later, or if nothing was paid at the counter.
    if (lastPaid) {
      return { tone: 'blue' as const, label: 'Credit paid', detail: `${peso(counterPaid)} at counter, ${peso(laterPaid)} paid ${later.length > 1 ? `in ${later.length} payments, last ` : ''}${shortDate(lastPaid.createdAt)}` }
    }
    return o.paymentMethod
      ? { tone: 'green' as const, label: 'Paid', detail: paymentMethodLabel[o.paymentMethod] }
      : { tone: 'blue' as const, label: 'Credit paid', detail: `${peso(o.amountPaid)} paid off` }
  }
  if (o.amountPaid > 0) {
    return {
      tone: 'yellow' as const,
      label: 'Credit',
      detail: `Paid ${peso(o.amountPaid)} of ${peso(due)}, owes ${peso(o.balance)}${lastPaid ? `, last paid ${shortDate(lastPaid.createdAt)}` : ''}`,
    }
  }
  return { tone: 'red' as const, label: 'Unpaid', detail: `Owes ${peso(o.balance)}` }
}

export function PaymentCell({ order, payments }: { order: Paid; payments?: OrderPayment[] }) {
  const s = paymentState(order, payments)
  return (
    <div className="space-y-0.5">
      <Badge tone={s.tone}>{s.label}</Badge>
      <p className={s.tone === 'red' || s.tone === 'yellow' ? 'text-xs font-medium text-red-700' : 'text-xs text-slate-500'}>{s.detail}</p>
    </div>
  )
}

/** Payments of the orders on screen, oldest first, keyed by order id. Reloads when any of their balances change. */
export function useOrderPayments(orders: Pick<OrderDetail, 'id' | 'amountPaid'>[]): Map<string, OrderPayment[]> {
  const [byOrder, setByOrder] = useState<Map<string, OrderPayment[]>>(new Map())
  const key = orders.map((o) => `${o.id}:${o.amountPaid}`).join(',')

  useEffect(() => {
    const ids = key ? key.split(',').map((k) => k.split(':')[0]) : []
    if (ids.length === 0) return
    let cancelled = false
    db.from('order_payments')
      .select('order_id, amount, method, created_at')
      .in('order_id', ids)
      .order('created_at')
      .then(({ data, error }) => {
        if (cancelled || error) return
        const map = new Map<string, OrderPayment[]>()
        for (const r of (data ?? []) as { order_id: string; amount: number | string; method: PaymentMethod; created_at: string }[]) {
          map.set(r.order_id, [...(map.get(r.order_id) ?? []), { amount: Number(r.amount), method: r.method, createdAt: r.created_at }])
        }
        setByOrder(map)
      })
    return () => {
      cancelled = true
    }
  }, [key])

  return byOrder
}
