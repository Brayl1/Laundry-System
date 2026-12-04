import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { formatDateTime, peso } from '@/lib/format'
import { Button, Card, ErrorNote, Input, PageHeader, PageLoader } from '@/shared/ui'
import { CUSTOMERS_PAGE_SIZE, fetchCustomerStats, type CustomerPage } from './api'

export function CustomersPage() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState<CustomerPage | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Wait for a pause in typing, then ask the database for one page.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query)
      setPage(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    let cancelled = false
    setData(null)
    fetchCustomerStats(search, page)
      .then((result) => {
        if (cancelled) return
        setData(result)
        setError(null)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [search, page])

  const visible = data?.rows ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / CUSTOMERS_PAGE_SIZE)) : 1

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={data ? `${data.total} returning customers, highest spenders first` : 'Returning customers'}
      />
      <Card className="mb-4 p-4">
        <Input
          icon={<Search />}
          placeholder="Search by name or phone…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search customers"
        />
      </Card>
      <div className="mb-4">
        <ErrorNote message={error} />
      </div>

      {!data ? (
        !error && <PageLoader />
      ) : visible.length === 0 ? (
        <Card className="py-12 text-center text-sm text-slate-500">
          {search === '' ? 'No returning customers yet. They are added from New Transaction.' : 'No customers match your search.'}
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-600">
              <tr>
                {['Customer', 'Phone', 'Orders', 'Total spent', 'Last order'].map((c) => (
                  <th key={c} scope="col" className="px-4 py-3 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{c.name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{c.phone}</td>
                  <td className="px-4 py-3 tabular-nums">{c.orderCount}</td>
                  <td className="px-4 py-3 tabular-nums">{peso(c.totalSpent)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-600">{c.lastOrderAt ? formatDateTime(c.lastOrderAt) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > CUSTOMERS_PAGE_SIZE && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {page + 1} of {pages}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
