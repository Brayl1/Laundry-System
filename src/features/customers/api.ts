import { supabase, unwrap } from '@/lib/supabase'

/** Customers are searched and paged in the database (issue #13). */
export const CUSTOMERS_PAGE_SIZE = 25

export interface CustomerStat {
  id: string
  name: string
  phone: string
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
      createdAt: r.created_at!,
      orderCount: Number(r.order_count ?? 0),
      totalSpent: Number(r.total_spent ?? 0),
      lastOrderAt: r.last_order_at,
    })),
  }
}
