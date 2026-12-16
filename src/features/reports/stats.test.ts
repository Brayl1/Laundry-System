import { describe, expect, it } from 'vitest'
import { buildHeatmap, buildReport, rangeStart, type RawReport } from './stats'

function raw(overrides: Partial<RawReport> = {}): RawReport {
  return {
    total_orders: 1,
    total_weight: 6,
    total_income: 160,
    daily: [{ date: '2025-10-15', income: 160, orders: 1, collected: 160 }],
    payment_counts: { cash: 0, qr: 1 },
    collected: { cash: 0, qr: 160 },
    mix: { walk_in: 1, returning: 0, self_service: 0, full_service: 1 },
    heatmap: [{ day: 2, hour: 20, count: 1 }],
    outstanding: { orders: 0, credit: 0, total: 0 },
    ...overrides,
  }
}

describe('buildReport', () => {
  const now = new Date(2025, 9, 15, 21, 0)

  it('reproduces the demo report for a single order', () => {
    const { summary, collected } = buildReport(raw(), null, now)
    expect(summary).toMatchObject({
      totalOrders: 1,
      totalWeight: 6,
      totalIncome: 160,
      avgOrderValue: 160,
      payments: { cash: 0, qr: 1 },
      walkIn: 1,
      fullService: 1,
    })
    expect(summary.daily).toEqual([{ date: '2025-10-15', label: 'Oct 15', income: 160, orders: 1, collected: 160 }])
    expect(collected).toEqual({ cash: 0, qr: 160 })
  })

  it('counts money received on a day with no new orders', () => {
    const { summary } = buildReport(
      raw({ daily: [{ date: '2025-10-10', income: 300, orders: 1, collected: 100 }, { date: '2025-10-15', income: 0, orders: 0, collected: 200 }] }),
      rangeStart('7d', now),
      now,
    )
    expect(summary.daily.at(-1)).toMatchObject({ date: '2025-10-15', orders: 0, income: 0, collected: 200 })
  })

  it('fills empty days inside a fixed range', () => {
    const { summary } = buildReport(raw(), rangeStart('7d', now), now)
    expect(summary.daily).toHaveLength(7)
    expect(summary.daily.filter((d) => d.orders > 0)).toHaveLength(1)
    expect(summary.daily.at(-1)?.date).toBe('2025-10-15')
  })

  it('returns zero average when there are no orders', () => {
    const empty = raw({ total_orders: 0, total_weight: 0, total_income: 0, daily: [], heatmap: [] })
    expect(buildReport(empty, null, now).summary.avgOrderValue).toBe(0)
  })

  it('passes the outstanding balances through, order balances and credit counted separately', () => {
    const { outstanding } = buildReport(raw({ outstanding: { orders: 390, credit: 1345, total: 1735 } }), null, now)
    expect(outstanding).toEqual({ orders: 390, credit: 1345, total: 1735 })
  })
})

describe('buildHeatmap', () => {
  it('places each weekday (Monday first) and hour, and finds the peak', () => {
    const map = buildHeatmap([
      { day: 2, hour: 9, count: 2 },
      { day: 2, hour: 14, count: 1 },
      { day: 6, hour: 7, count: 1 },
    ])
    expect(map.cells[2][9]).toBe(2)
    expect(map.cells[2][14]).toBe(1)
    expect(map.cells[6][7]).toBe(1)
    expect(map.peak).toEqual({ day: 2, hour: 9, count: 2 })
    expect(map.max).toBe(2)
  })

  it('has no peak for no orders', () => {
    expect(buildHeatmap([]).peak).toBeNull()
  })
})
