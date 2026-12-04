import { db } from '@/lib/untyped'
import type { AuditAction, AuditEntry } from './tone'

/** The audit log is read one page at a time; filters run in the database (issue #12). */
export const AUDIT_PAGE_SIZE = 50

export type AuditGroup = 'all' | 'orders' | 'money' | 'stock' | 'records' | 'admin'

/** Which tables each filter tab covers. Every table with an audit trigger is in exactly one group. */
export const AUDIT_GROUPS: Record<Exclude<AuditGroup, 'all'>, string[]> = {
  orders: ['orders', 'order_addons', 'order_machine_uses'],
  money: ['order_payments', 'ledger_entries'],
  stock: ['stock_movements', 'supplies'],
  records: ['customers', 'machines', 'shelves', 'shelf_bins'],
  admin: ['settings', 'addons', 'profiles'],
}

export interface AuditFilter {
  group: AuditGroup
  action: AuditAction | 'all'
  /** Words in the summary. */
  search: string
  /** yyyy-mm-dd, local time, inclusive. Empty = no limit. */
  from: string
  to: string
  /** Counts from 0. */
  page: number
}

export interface AuditPage {
  entries: AuditEntry[]
  /** Lines that match the filter, over all pages. */
  total: number
}

interface AuditRow {
  id: number
  created_at: string
  action: AuditAction
  entity: string
  summary: string
  actor: { display_name: string; role: 'admin' | 'cashier' } | null
}

/** yyyy-mm-dd at local midnight, as an ISO timestamp. */
function localMidnight(key: string, addDays = 0): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d + addDays).toISOString()
}

/** One page of log lines, newest first. `details` is left out here and loaded by fetchAuditDetails when a line opens. */
export async function fetchAuditPage(f: AuditFilter): Promise<AuditPage> {
  const start = f.page * AUDIT_PAGE_SIZE
  let query = db
    .from('audit_log')
    .select('id, created_at, action, entity, summary, actor:profiles(display_name, role)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(start, start + AUDIT_PAGE_SIZE - 1)

  if (f.group !== 'all') query = query.in('entity', AUDIT_GROUPS[f.group])
  if (f.action !== 'all') query = query.eq('action', f.action)
  const words = f.search.trim().replace(/[%_\\]/g, '')
  if (words) query = query.ilike('summary', `%${words}%`)
  if (f.from) query = query.gte('created_at', localMidnight(f.from))
  if (f.to) query = query.lt('created_at', localMidnight(f.to, 1))

  const { data, error, count } = await query
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as unknown as AuditRow[]
  return {
    total: count ?? rows.length,
    entries: rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      action: r.action,
      entity: r.entity,
      summary: r.summary,
      details: null,
      actorName: r.actor?.display_name ?? 'System',
      actorRole: r.actor?.role ?? null,
    })),
  }
}

/** The copy of the row (create, delete) or the changed columns (edit) for one line. */
export async function fetchAuditDetails(id: number): Promise<Record<string, unknown> | null> {
  const { data, error } = await db.from('audit_log').select('details').eq('id', id).single()
  if (error) throw new Error(error.message)
  return (data as { details: Record<string, unknown> | null }).details
}
