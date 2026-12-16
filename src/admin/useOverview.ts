import { useCallback, useEffect, useState } from 'react'
import type { Machine, OrderDetail } from '@/lib/types'
import { fetchMachines } from '@/features/settings'
import { fetchActiveOrders, fetchRecentOrders, subscribeToOrders } from '@/features/orders'
import { fetchReport, rangeStart, type ReportSummary } from '@/features/reports'

export interface Overview {
  /** Last 7 days, with empty days included, for the chart. */
  week: ReportSummary
  today: { income: number; orders: number }
  active: OrderDetail[]
  recent: OrderDetail[]
  machines: Machine[]
}

/** Loads the dashboard figures and refreshes them whenever any till creates or updates an order. */
export function useOverview() {
  const [overview, setOverview] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    const start = rangeStart('7d')
    Promise.all([fetchReport(start), fetchActiveOrders(), fetchRecentOrders(6), fetchMachines()])
      .then(([report, active, recent, machines]) => {
        // Income on the Overview is money received, on the day it was paid: a payment today on an
        // older order, or on a customer's credit, counts today.
        const week = { ...report.summary, daily: report.summary.daily.map((d) => ({ ...d, income: d.collected })) }
        const todayPoint = week.daily.at(-1)
        setOverview({
          week,
          today: { income: todayPoint?.collected ?? 0, orders: todayPoint?.orders ?? 0 },
          active,
          recent,
          machines,
        })
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    refresh()
    return subscribeToOrders(refresh)
  }, [refresh])

  return { overview, error }
}
