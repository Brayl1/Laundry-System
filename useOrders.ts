import { useCallback, useEffect, useRef, useState } from 'react'
import type { OrderDetail, OrderStatus } from '@/lib/types'
import { fetchOrders, ORDERS_PAGE_SIZE, subscribeToOrders, updateOrderStatus, type OrderQuery } from './api'

/** One page of orders that grows with `loadMore`. Search and status filter are applied in the database. */
export function useOrders(filter: Pick<OrderQuery, 'search' | 'status'>) {
  const [orders, setOrders] = useState<OrderDetail[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState(ORDERS_PAGE_SIZE)
  const query = useRef<OrderQuery>({ limit, ...filter })
  query.current = { limit, ...filter }

  // A new search or status starts again from the first page.
  useEffect(() => {
    setLimit(ORDERS_PAGE_SIZE)
  }, [filter.search, filter.status])

  const refresh = useCallback(() => {
    fetchOrders(query.current)
      .then((data) => {
        setOrders(data)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh, limit, filter.search, filter.status])

  useEffect(() => subscribeToOrders(refresh), [refresh])

  const setStatus = useCallback(
    async (id: string, status: OrderStatus) => {
      // Optimistic: update locally, roll back by refetching on failure.
      setOrders((prev) => prev?.map((o) => (o.id === id ? { ...o, status } : o)) ?? prev)
      try {
        await updateOrderStatus(id, status)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not update status')
        refresh()
      }
    },
    [refresh],
  )

  const loadMore = useCallback(() => setLimit((n) => n + ORDERS_PAGE_SIZE), [])
  const hasMore = orders !== null && orders.length >= limit

  return { orders, error, setStatus, loadMore, hasMore, refresh }
}
