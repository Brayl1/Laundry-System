import { db } from '@/lib/untyped'
import { localDateKey } from '@/lib/format'
import type { CustomerLedger, CustomerRef, LedgerEntry, LedgerKind } from './calc'

interface BalanceRow {
  customer_id: string
  name: string
  phone: string
  credit_balance: number | string
  entry_count: number
  last_entry_at: string | null
  next_due: string | null
}

interface EntryRow {
  id: string
  customer_id: string
  kind: LedgerKind
  amount: number | string
  due_date: string | null
  note: string | null
  created_at: string
  reverses_id: string | null
}

export interface LedgerData {
  customers: CustomerRef[]
  /** One row per customer with credit entries. Entries are loaded per customer with fetchLedgerEntries. */
  ledgers: CustomerLedger[]
}

/**
 * The balances come from the customer_balances view (issues #4 and #13): the database adds up each customer's
 * credit, so the page never loads every entry. Unpaid orders are not in the ledger; they are paid from Orders.
 */
export async function fetchLedger(): Promise<LedgerData> {
  const { data, error } = await db
    .from('customer_balances')
    .select('customer_id, name, phone, credit_balance, entry_count, last_entry_at, next_due')
    .gt('entry_count', 0)
    .order('credit_balance', { ascending: false })
    .order('name')
  if (error) throw new Error(error.message)
  const today = localDateKey(new Date())
  const ledgers = ((data ?? []) as BalanceRow[]).map((r): CustomerLedger => {
    const balance = Number(r.credit_balance)
    return {
      id: r.customer_id,
      name: r.name,
      phone: r.phone,
      charged: 0,
      paid: 0,
      balance,
      nextDue: r.next_due,
      overdue: balance > 0 && r.next_due !== null && r.next_due < today,
      lastActivity: r.last_entry_at,
      entries: [],
    }
  })
  return { customers: ledgers.map(({ id, name, phone }) => ({ id, name, phone })), ledgers }
}

export interface LedgerEntryWithReversal extends LedgerEntry {
  /** The entry this one cancels, if it is a reversal. */
  reversesId: string | null
  /** True when a later entry cancels this one. */
  reversed: boolean
}

/** Every entry of one customer, newest first. Loaded only when their history is opened. */
export async function fetchLedgerEntries(customerId: string): Promise<LedgerEntryWithReversal[]> {
  const { data, error } = await db.from('ledger_entries').select('*').eq('customer_id', customerId).order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as EntryRow[]
  const reversedIds = new Set(rows.map((r) => r.reverses_id).filter(Boolean))
  return rows.map((r) => ({
    id: r.id,
    customerId: r.customer_id,
    kind: r.kind,
    amount: Number(r.amount),
    dueDate: r.due_date,
    note: r.note,
    createdAt: r.created_at,
    reversesId: r.reverses_id,
    reversed: reversedIds.has(r.id),
  }))
}

export interface NewEntry {
  customerId: string
  kind: LedgerKind
  amount: number
  dueDate: string | null
  note: string
}

export async function addLedgerEntry(entry: NewEntry): Promise<void> {
  const { error } = await db.from('ledger_entries').insert({
    customer_id: entry.customerId,
    kind: entry.kind,
    amount: entry.amount,
    due_date: entry.kind === 'charge' ? entry.dueDate : null,
    note: entry.note.trim() || null,
  })
  if (error) throw new Error(error.message)
}

/**
 * Fixes a wrong entry with a reversing entry of the opposite kind (issue #16). Both stay in the ledger and the
 * audit log; entries are never edited or deleted. Admins only.
 */
export async function reverseLedgerEntry(id: string, note: string): Promise<void> {
  const { error } = await db.rpc('reverse_ledger_entry', { p_entry_id: id, p_note: note.trim() || null })
  if (error) throw new Error(error.message)
}
