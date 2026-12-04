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
export async function recordPayment(orderId: string, amount: number, method: PaymentMethod, reference: string): Promise<void> {
  const { error } = await db.rpc('record_payment', {
    p_order_id: orderId,
    p_amount: Math.round(amount * 100) / 100,
    p_method: method,
    p_reference: method === 'qr' ? reference.trim() || null : null,
  })
  if (error) throw new Error(error.message)
}
