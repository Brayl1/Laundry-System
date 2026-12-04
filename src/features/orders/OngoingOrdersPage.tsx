import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import type { OrderDetail, OrderStatus } from '@/lib/types'
import { orderStatusLabel } from '@/lib/format'
import { statusStyle } from '@/lib/statusStyle'
import { cn } from '@/shared/cn'
import { Button, Card, ErrorNote, Input, PageHeader, PageLoader } from '@/shared/ui'
import { ReceiptModal } from '@/features/receipt'
import { fetchStatusCounts, subscribeToOrders, type StatusCounts } from './api'
import { OrderDetailPanel } from './OrderDetailPanel'
import { OrdersTable } from './OrdersTable'
import { RecordPaymentModal } from './RecordPaymentModal'
import { useOrders } from './useOrders'

type StatusFilter = OrderStatus | 'all' | 'active'

/** One-tap status tabs with live counts, in the order an order moves through the shop. */
const tabs: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'In progress' },
  { key: 'pending', label: orderStatusLabel.pending },
  { key: 'washing', label: orderStatusLabel.washing },
  { key: 'drying', label: orderStatusLabel.drying },
  { key: 'done', label: orderStatusLabel.done },
  { key: 'claimed', label: orderStatusLabel.claimed },
]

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
  const [openId, setOpenId] = useState<string | null>(null)
  const [counts, setCounts] = useState<StatusCounts | null>(null)
  const { orders, error, setStatus, loadMore, hasMore, refresh } = useOrders({ search, status: filter })

  // Counts follow the search and update live, like the list.
  useEffect(() => {
    let cancelled = false
    const load = () =>
      fetchStatusCounts(search)
        .then((c) => !cancelled && setCounts(c))
        .catch(() => !cancelled && setCounts(null))
    load()
    const stop = subscribeToOrders(load)
    return () => {
      cancelled = true
      stop()
    }
  }, [search])

  // The database does the searching, so wait for a pause in typing before asking it.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const visible = orders ?? []
  // The panel reads the order from the list, so a payment or status change shows there at once.
  const opened = visible.find((o) => o.id === openId) ?? null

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
        </div>
        <div role="group" aria-label="Filter by status" className="-mb-1 mt-3 flex gap-1 overflow-x-auto pb-1">
          {tabs.map((t) => {
            const selected = filter === t.key
            const dot = t.key === 'all' || t.key === 'active' ? null : statusStyle[t.key].dot
            return (
              <button
                key={t.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setFilter(t.key)}
                className={cn(
                  'inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg px-3 text-sm whitespace-nowrap',
                  selected ? 'bg-slate-900 font-medium text-white' : 'text-slate-700 hover:bg-slate-100',
                )}
              >
                {dot && <span className={cn('size-2 rounded-full', dot)} aria-hidden />}
                {t.label}
                <span
                  className={cn(
                    'min-w-6 rounded-full px-1.5 text-center text-xs tabular-nums',
                    selected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700',
                  )}
                >
                  {counts ? counts[t.key] : '–'}
                </span>
              </button>
            )
          })}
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
          <OrdersTable orders={visible} onStatusChange={setStatus} onPrint={setPrinting} onPay={setPaying} onOpen={(o) => setOpenId(o.id)} />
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

      <OrderDetailPanel order={opened} onClose={() => setOpenId(null)} onPrint={setPrinting} onPay={setPaying} />

      <ReceiptModal order={printing} onClose={() => setPrinting(null)} />
    </div>
  )
}
