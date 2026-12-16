import { db } from '@/lib/untyped'
import { supabase, unwrap } from '@/lib/supabase'
import { mapOrderDetail } from '@/lib/orderDetail'
import type { OrderDetail, PaymentMethod } from '@/lib/types'
import { localDateKey } from '@/lib/format'
import type { CustomerLedger, CustomerRef, LedgerEntry, LedgerKind } from './calc'

interface BalanceRow {
  customer_id: string
  name: string
  phone: string
  order_balance: number | string
  open_orders: number
  total_owed: number | string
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
  interest_for: string | null
}

export interface LedgerData {
  customers: CustomerRef[]
  /** One row per customer who owes money (unpaid orders or credit) or has credit entries. */
  ledgers: CustomerLedger[]
}

/**
 * The balances come from the customer_balances view (issues #4 and #13). A returning customer who leaves with an
 * unpaid or part-paid order shows up here automatically: the view adds their unpaid order balances to their manual
 * credit. Nothing is copied into ledger_entries, so there is still one record of each debt.
 */
export async function fetchLedger(): Promise<LedgerData> {
  const { data, error } = await db
    .from('customer_balances')
    .select('customer_id, name, phone, order_balance, open_orders, credit_balance, total_owed, entry_count, last_entry_at, next_due')
    .or('entry_count.gt.0,total_owed.gt.0')
    .order('total_owed', { ascending: false })
    .order('name')
  if (error) throw new Error(error.message)
  const today = localDateKey(new Date())
  const ledgers = ((data ?? []) as BalanceRow[]).map((r): CustomerLedger => {
    const credit = Number(r.credit_balance)
    // What they owe in all: unpaid orders plus credit. A credit overpayment still shows as a negative balance.
    const balance = Number(r.total_owed) > 0 ? Number(r.total_owed) : credit
    return {
      id: r.customer_id,
      name: r.name,
      phone: r.phone,
      charged: 0,
      paid: 0,
      balance,
      nextDue: r.next_due,
      overdue: credit > 0 && r.next_due !== null && r.next_due < today,
      orderBalance: Number(r.order_balance),
      openOrders: r.open_orders,
      creditBalance: credit,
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
  /** Set on the automatic daily interest charges: the day it is for. */
  interestFor: string | null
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
    interestFor: r.interest_for ?? null,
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

/** Orders of one customer that still have a balance, oldest first. Shown in their ledger history. */
export async function fetchUnpaidOrders(customerId: string): Promise<OrderDetail[]> {
  const rows = unwrap(await supabase.from('order_details').select('*').eq('customer_id', customerId).order('created_at'))
  return rows.map(mapOrderDetail).filter((o) => o.balance > 0)
}

export interface CustomerPaymentResult {
  /** Orders that received part of the payment, oldest first. */
  orders: { code: string; amount: number }[]
  /** What went to the manual credit after the orders were paid. */
  credit: number
}

/**
 * One payment from a customer for everything they owe. The database pays their oldest unpaid orders first
 * and puts anything left on their manual credit, so orders, ledger and reports stay in step.
 */
export async function payCustomerBalance(p: {
  customerId: string
  amount: number
  method: PaymentMethod
  referenceNo: string
  note: string
  qrAccountId?: string | null
}): Promise<CustomerPaymentResult> {
  const { data, error } = await db.rpc('pay_customer_balance', {
    p_customer_id: p.customerId,
    p_amount: Math.round(p.amount * 100) / 100,
    p_method: p.method,
    p_reference: p.method === 'qr' ? p.referenceNo.trim() || null : null,
    p_note: p.note.trim() || null,
    p_qr_account_id: p.method === 'qr' ? (p.qrAccountId ?? null) : null,
  })
  if (error) throw new Error(error.message)
  const r = data as { orders: { code: string; amount: number | string }[]; credit: number | string }
  return { orders: r.orders.map((o) => ({ code: o.code, amount: Number(o.amount) })), credit: Number(r.credit) }
}

/** Daily interest on what customers owe, as a percentage (0 = off). */
export async function fetchInterestRate(): Promise<number> {
  const { data, error } = await db.from('settings').select('ledger_interest_pct').eq('id', 1).single()
  if (error) throw new Error(error.message)
  return Number((data as { ledger_interest_pct: number | string }).ledger_interest_pct ?? 0)
}

export async function setInterestRate(pct: number): Promise<void> {
  const { error } = await db
    .from('settings')
    .update({ ledger_interest_pct: Math.round(pct * 1000) / 1000, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .select('id')
    .single()
  if (error) throw new Error(error.message)
}

/**
 * Adds today's interest charges if they are not there yet. The database also does this every night;
 * calling it on page load covers a missed night. Charging twice on one day is impossible.
 */
export async function accrueInterest(): Promise<number> {
  const { data, error } = await db.rpc('accrue_ledger_interest')
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}
