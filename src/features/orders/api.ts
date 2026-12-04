import { supabase, unwrap } from '@/lib/supabase'
import { db } from '@/lib/untyped'
import { mapOrderDetail } from '@/lib/orderDetail'
import type { OrderDetail, OrderStatus, PaymentMethod } from '@/lib/types'

/** Orders are loaded a page at a time (issue #13). "Load older orders" adds another page. */
export const ORDERS_PAGE_SIZE = 50

export interface OrderQuery {
  /** How many of the newest matching orders to load. */
  limit: number
  /** Order code, customer or cashier name. Matched in the database. */
  search?: string
  /** 'active' = not yet Ready or Claimed. */
  status?: OrderStatus | 'all' | 'active'
}

/** Strips characters that would break a PostgREST `or()` filter. */
const clean = (q: string) => q.trim().replace(/[%,()*\\]/g, '')

export async function fetchOrders({ limit, search = '', status = 'all' }: OrderQuery): Promise<OrderDetail[]> {
  let query = supabase.from('order_details').select('*').order('created_at', { ascending: false }).limit(limit)
  if (status === 'active') query = query.in('status', ['pending', 'washing', 'drying'])
  else if (status !== 'all') query = query.eq('status', status)
  const q = clean(search)
  if (q) query = query.or(`code.ilike.%${q}%,customer_name.ilike.%${q}%,cashier_name.ilike.%${q}%`)
  return unwrap(await query).map(mapOrderDetail)
}

/** Orders that are still in the shop's hands: received, washing or drying. */
export async function fetchActiveOrders(): Promise<OrderDetail[]> {
  return fetchOrders({ limit: 200, status: 'active' })
}

export async function fetchRecentOrders(count: number): Promise<OrderDetail[]> {
  return fetchOrders({ limit: count })
}

export async function updateOrderStatus(id: string, status: OrderStatus): Promise<void> {
  unwrap(await supabase.from('orders').update({ status }).eq('id', id).select('id').single())
}

let feedCount = 0

/**
 * Calls `onChange` when any order or payment changes, from any till. Bursts of changes (a wash start also writes
 * stock and machine rows) are folded into one call, so an open page reloads its one page once.
 */
export function subscribeToOrders(onChange: () => void): () => void {
  let timer: number | undefined
  const fire = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(onChange, 400)
  }
  // Unique name per subscriber: the cashier orders page and the admin overview both listen.
  const channel = supabase
    .channel(`orders-feed-${++feedCount}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, fire)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_payments' }, fire)
    .subscribe()
  return () => {
    window.clearTimeout(timer)
    supabase.removeChannel(channel)
  }
}

/** A later or part payment on an order that still has a balance (BR18, BR19). Checked against the balance in the database. */
export async function recordPayment(orderId: string, amount: number, method: PaymentMethod, reference: string, qrAccountId: string | null = null): Promise<void> {
  const { error } = await db.rpc('record_payment', {
    p_order_id: orderId,
    p_amount: Math.round(amount * 100) / 100,
    p_method: method,
    p_reference: method === 'qr' ? reference.trim() || null : null,
    p_qr_account_id: method === 'qr' ? qrAccountId : null,
  })
  if (error) throw new Error(error.message)
}

export type StatusCounts = Record<OrderStatus | 'all' | 'active', number>

/**
 * How many orders are in each status, for the tabs on the Orders page. Counted in the database (no rows come
 * back), with the same search as the list so the numbers match what a tab shows.
 */
export async function fetchStatusCounts(search = ''): Promise<StatusCounts> {
  const q = clean(search)
  const count = async (status: OrderStatus | null) => {
    let query = supabase.from('order_details').select('id', { count: 'exact', head: true })
    if (status) query = query.eq('status', status)
    if (q) query = query.or(`code.ilike.%${q}%,customer_name.ilike.%${q}%,cashier_name.ilike.%${q}%`)
    const { count: n, error } = await query
    if (error) throw new Error(error.message)
    return n ?? 0
  }
  const [all, pending, washing, drying, done, claimed] = await Promise.all([
    count(null),
    count('pending'),
    count('washing'),
    count('drying'),
    count('done'),
    count('claimed'),
  ])
  return { all, active: pending + washing + drying, pending, washing, drying, done, claimed }
}

export interface OrderPayment {
  id: string
  createdAt: string
  amount: number
  method: PaymentMethod
  referenceNo: string | null
  /** The shop QR code a QR payment went to, if one was chosen. */
  qrName: string | null
  receivedBy: string | null
}

export interface MachineUse {
  id: string
  machine: string
  cycle: 'wash' | 'dry'
  startedAt: string
  endedAt: string | null
}

export interface OrderHistory {
  readyAt: string | null
  claimedAt: string | null
  notes: string | null
  payments: OrderPayment[]
  machineUses: MachineUse[]
}

/** What the detail panel shows beyond the list row: when it became ready and was claimed, its payments and cycles. */
export async function fetchOrderHistory(orderId: string): Promise<OrderHistory> {
  const [order, payments, uses] = await Promise.all([
    db.from('orders').select('ready_at, claimed_at, notes').eq('id', orderId).single(),
    db
      .from('order_payments')
      .select('id, created_at, amount, method, reference_no, qr:qr_accounts(name), receiver:profiles(display_name)')
      .eq('order_id', orderId)
      .order('created_at'),
    db
      .from('order_machine_uses')
      .select('id, cycle_type, started_at, ended_at, machine:machines(label)')
      .eq('order_id', orderId)
      .order('started_at'),
  ])
  for (const r of [order, payments, uses]) if (r.error) throw new Error(r.error.message)
  const o = order.data as { ready_at: string | null; claimed_at: string | null; notes: string | null }
  type PaymentRow = { id: string; created_at: string; amount: number | string; method: PaymentMethod; reference_no: string | null; qr: { name: string } | null; receiver: { display_name: string } | null }
  type UseRow = { id: string; cycle_type: 'wash' | 'dry'; started_at: string; ended_at: string | null; machine: { label: string } | null }
  return {
    readyAt: o.ready_at,
    claimedAt: o.claimed_at,
    notes: o.notes,
    payments: ((payments.data ?? []) as unknown as PaymentRow[]).map((p) => ({
      id: p.id,
      createdAt: p.created_at,
      amount: Number(p.amount),
      method: p.method,
      referenceNo: p.reference_no,
      qrName: p.qr?.name ?? null,
      receivedBy: p.receiver?.display_name ?? null,
    })),
    machineUses: ((uses.data ?? []) as unknown as UseRow[]).map((u) => ({
      id: u.id,
      machine: u.machine?.label ?? 'A machine',
      cycle: u.cycle_type,
      startedAt: u.started_at,
      endedAt: u.ended_at,
    })),
  }
}
