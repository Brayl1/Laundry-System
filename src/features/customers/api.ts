import { supabase, unwrap } from '@/lib/supabase'

/** Customers are searched and paged in the database (issue #13). */
export const CUSTOMERS_PAGE_SIZE = 25

export interface CustomerStat {
  id: string
  name: string
  phone: string
  address: string | null
  createdAt: string
  orderCount: number
  totalSpent: number
  lastOrderAt: string | null
}

export interface CustomerPage {
  rows: CustomerStat[]
  /** How many customers match the search, over all pages. */
  total: number
}

/** One page of customers, highest spenders first. `page` counts from 0. */
export async function fetchCustomerStats(search = '', page = 0): Promise<CustomerPage> {
  const from = page * CUSTOMERS_PAGE_SIZE
  let query = supabase
    .from('customer_stats')
    .select('*', { count: 'exact' })
    .order('total_spent', { ascending: false })
    .order('name')
    .range(from, from + CUSTOMERS_PAGE_SIZE - 1)
  const q = search.trim().replace(/[%,()*\\]/g, '')
  if (q) query = query.or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
  const res = await query
  const rows = unwrap(res)
  // View columns are all nullable in generated types; the underlying tables guarantee them.
  return {
    total: res.count ?? rows.length,
    rows: rows.map((r) => ({
      id: r.id!,
      name: r.name!,
      phone: r.phone!,
      address: r.address ?? null,
      createdAt: r.created_at!,
      orderCount: Number(r.order_count ?? 0),
      totalSpent: Number(r.total_spent ?? 0),
      lastOrderAt: r.last_order_at,
    })),
  }
}

export interface CustomerInput {
  name: string
  phone: string
  address: string
}

function clean(c: CustomerInput) {
  return { name: c.name.trim(), phone: c.phone.trim(), address: c.address.trim() || null }
}

function friendly(error: { code?: string; message: string }): Error {
  if (error.code === '23505') return new Error('A customer with that phone number already exists.')
  if (error.code === '23503') return new Error('This customer has orders or ledger entries, so they cannot be deleted.')
  if (error.code === '23514') return new Error('The address is too long (100 characters at most).')
  return new Error(error.message)
}

export async function addCustomer(c: CustomerInput): Promise<void> {
  const { error } = await supabase.from('customers').insert(clean(c)).select('id').single()
  if (error) throw friendly(error)
}

export async function updateCustomer(id: string, c: CustomerInput): Promise<void> {
  const { error } = await supabase.from('customers').update(clean(c)).eq('id', id).select('id').single()
  if (error) throw friendly(error)
}

export async function deleteCustomer(id: string): Promise<void> {
  const { error, count } = await supabase.from('customers').delete({ count: 'exact' }).eq('id', id)
  if (error) throw friendly(error)
  if (count === 0) throw new Error('The customer could not be deleted. Only admins can delete customers.')
}
