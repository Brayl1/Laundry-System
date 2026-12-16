import type { PaymentMethod } from '@/lib/types'
import { localDateKey } from '@/lib/format'

export type RangeKey = 'today' | '7d' | '30d' | 'all'

export const RANGES: { key: RangeKey; label: string; days: number | null }[] = [
  { key: 'today', label: 'Today', days: 1 },
  { key: '7d', label: '7 days', days: 7 },
  { key: '30d', label: '30 days', days: 30 },
  { key: 'all', label: 'All time', days: null },
]

/** Start of the range in local time, or null for all time. */
export function rangeStart(key: RangeKey, now = new Date()): Date | null {
  const days = RANGES.find((r) => r.key === key)?.days
  if (!days) return null
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  start.setDate(start.getDate() - (days - 1))
  return start
}

export interface DailyPoint {
  date: string
  label: string
  income: number
  orders: number
  /** Money received that day (payments on any order, and on credit), by the day it was paid. */
  collected: number
}

export interface ReportSummary {
  totalOrders: number
  totalWeight: number
  totalIncome: number
  avgOrderValue: number
  daily: DailyPoint[]
  payments: Record<PaymentMethod, number>
  walkIn: number
  returning: number
  selfService: number
  fullService: number
}

const dayLabel = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const round2 = (n: number) => Math.round(n * 100) / 100

/** Orders per weekday (Monday first) and hour of day, in local time. */
export interface Heatmap {
  /** cells[day][hour], day 0 = Monday. */
  cells: number[][]
  max: number
  peak: { day: number; hour: number; count: number } | null
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** What the report_summary database function returns. The database adds everything up; the browser only draws it. */
export interface RawReport {
  total_orders: number
  total_weight: number
  total_income: number
  daily: { date: string; income: number; orders: number; collected?: number }[]
  /** Number of payments per method. */
  payment_counts: Record<PaymentMethod, number>
  /** Money received per method. */
  collected: Record<PaymentMethod, number>
  mix: { walk_in: number; returning: number; self_service: number; full_service: number }
  /** day 0 = Monday, hour 0 to 23, in the time zone that was asked for. */
  heatmap: { day: number; hour: number; count: number }[]
  outstanding: { orders: number; credit: number; total: number }
}

export interface Report {
  summary: ReportSummary
  heatmap: Heatmap
  collected: Record<PaymentMethod, number>
  /** What customers owe right now: unpaid order balances and credit ledger balances, each counted once. */
  outstanding: { orders: number; credit: number; total: number }
}

/** "2026-12-04" to a local Date at midnight. */
function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function buildHeatmap(rows: RawReport['heatmap']): Heatmap {
  const cells = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  let peak: Heatmap['peak'] = null
  for (const r of rows) {
    if (r.day < 0 || r.day > 6 || r.hour < 0 || r.hour > 23) continue
    cells[r.day][r.hour] += Number(r.count)
    if (!peak || cells[r.day][r.hour] > peak.count) peak = { day: r.day, hour: r.hour, count: cells[r.day][r.hour] }
  }
  return { cells, max: peak?.count ?? 0, peak }
}

/** Turns the database's totals into what the page draws. With a fixed range, empty days are included so gaps show. */
export function buildReport(raw: RawReport, start: Date | null, now = new Date()): Report {
  const byDay = new Map<string, DailyPoint>()
  if (start) {
    for (const d = new Date(start); d <= now; d.setDate(d.getDate() + 1)) {
      byDay.set(localDateKey(d), { date: localDateKey(d), label: dayLabel(d), income: 0, orders: 0, collected: 0 })
    }
  }
  for (const p of raw.daily) {
    byDay.set(p.date, { date: p.date, label: dayLabel(parseDateKey(p.date)), income: round2(Number(p.income)), orders: Number(p.orders), collected: round2(Number(p.collected ?? 0)) })
  }

  const totalOrders = Number(raw.total_orders)
  const totalIncome = round2(Number(raw.total_income))
  return {
    summary: {
      totalOrders,
      totalWeight: round2(Number(raw.total_weight)),
      totalIncome,
      avgOrderValue: totalOrders ? round2(totalIncome / totalOrders) : 0,
      daily: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)),
      payments: { cash: Number(raw.payment_counts.cash), qr: Number(raw.payment_counts.qr) },
      walkIn: Number(raw.mix.walk_in),
      returning: Number(raw.mix.returning),
      selfService: Number(raw.mix.self_service),
      fullService: Number(raw.mix.full_service),
    },
    heatmap: buildHeatmap(raw.heatmap),
    collected: { cash: round2(Number(raw.collected.cash)), qr: round2(Number(raw.collected.qr)) },
    outstanding: {
      orders: round2(Number(raw.outstanding.orders)),
      credit: round2(Number(raw.outstanding.credit)),
      total: round2(Number(raw.outstanding.total)),
    },
  }
}
