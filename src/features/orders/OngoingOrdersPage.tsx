import { useEffect, useState } from 'react'
import { Filter, Search } from 'lucide-react'
import { ORDER_STATUSES, type OrderDetail, type OrderStatus } from '@/lib/types'
import { orderStatusLabel } from '@/lib/format'
import { Button, Card, ErrorNote, Input, PageHeader, PageLoader } from '@/shared/ui'
import { ReceiptModal } from '@/features/receipt'
import { OrdersTable } from './OrdersTable'
import { RecordPaymentModal } from './RecordPaymentModal'
import { useOrders } from './useOrders'

type StatusFilter = OrderStatus | 'all' | 'active'

interface OngoingOrdersPageProps {
  title?: string
  subtitle?: string
  /** Shows a "Back to Dashboard" link (the cashier POS uses it; the admin panel has a sidebar instead). */
  backTo?: string
  emptyMessage?: string
}

export function OngoingOrdersPage({
  title = 'Ongoing Orders',
  subtitle,
  backTo,
  emptyMessage = 'No orders yet.',
}: OngoingOrdersPageProps) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [printing, setPrinting] = useState<OrderDetail | null>(null)
  const [paying, setPaying] = useState<OrderDetail | null>(null)
  const { orders, error, setStatus, loadMore, hasMore, refresh } = useOrders({ search, status: filter })

  // The database does the searching, so wait for a pause in typing before asking it.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const visible = orders ?? []

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} backTo={backTo} />
      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <Input
              icon={<Search />}
              placeholder="Search by Order ID, Cashier or Customer…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search orders"
            />
          </div>
          <label className="relative flex items-center">
            <Filter className="pointer-events-none absolute left-3 size-4 text-slate-400" aria-hidden />
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as StatusFilter)}
              aria-label="Filter by status"
              className="h-10 rounded-lg border border-transparent bg-slate-100 pr-8 pl-9 text-sm focus:border-slate-300 focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="active">Active (not done)</option>
              {ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {orderStatusLabel[s]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      <div className="mb-4">
        <ErrorNote message={error} />
      </div>

      {!orders ? (
        <PageLoader />
      ) : visible.length === 0 ? (
        <Card className="py-12 text-center text-sm text-slate-500">
          {search === '' && filter === 'all' ? emptyMessage : 'No orders match your search.'}
        </Card>
      ) : (
        <>
          <OrdersTable orders={visible} onStatusChange={setStatus} onPrint={setPrinting} onPay={setPaying} />
          {hasMore && (
            <div className="mt-4 text-center">
              <Button variant="outline" onClick={loadMore}>
                Load older orders
              </Button>
            </div>
          )}
        </>
      )}

      <RecordPaymentModal
        order={paying}
        onClose={() => setPaying(null)}
        onSaved={() => {
          setPaying(null)
          refresh()
        }}
      />

      <ReceiptModal order={printing} onClose={() => setPrinting(null)} />
    </div>
  )
}
