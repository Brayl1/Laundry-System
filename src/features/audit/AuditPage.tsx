import { useEffect, useState } from 'react'
import { ShieldCheck, UserRound } from 'lucide-react'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/shared/cn'
import { Badge, Button, Card, ErrorNote, Input, PageHeader, PageLoader } from '@/shared/ui'
import { AUDIT_PAGE_SIZE, fetchAuditDetails, fetchAuditPage, type AuditGroup, type AuditPage as AuditPageData } from './api'
import { auditTone, type AuditAction, type AuditTone } from './tone'

const dot: Record<AuditTone, string> = {
  red: 'bg-red-500 ring-red-200',
  green: 'bg-green-500 ring-green-200',
  amber: 'bg-amber-500 ring-amber-200',
  blue: 'bg-blue-500 ring-blue-200',
  slate: 'bg-slate-400 ring-slate-200',
}

const filters: { key: AuditGroup; label: string }[] = [
  { key: 'all', label: 'Everything' },
  { key: 'orders', label: 'Orders' },
  { key: 'money', label: 'Credit & payments' },
  { key: 'stock', label: 'Stock' },
  { key: 'records', label: 'Customers, machines, shelves' },
  { key: 'admin', label: 'Settings & staff' },
]

const actions: { key: AuditAction | 'all'; label: string }[] = [
  { key: 'all', label: 'Any action' },
  { key: 'create', label: 'Created' },
  { key: 'update', label: 'Edited' },
  { key: 'delete', label: 'Deleted' },
]

const permissions = [
  { role: 'Admin', tone: 'blue' as const, can: 'Everything: staff accounts, pricing and add-ons, machines, inventory, reports, ledger reversals and this log.' },
  { role: 'Cashier', tone: 'slate' as const, can: 'New transactions, payments, moving orders along, shelf locations, customers, restocks and ledger entries. No pricing, staff, reversals or deletions.' },
]

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return 'none'
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

export function AuditPage() {
  const [group, setGroup] = useState<AuditGroup>('all')
  const [action, setAction] = useState<AuditAction | 'all'>('all')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(0)
  const [data, setData] = useState<AuditPageData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  // Details are loaded only when a line is opened (issue #12), then kept for this visit.
  const [details, setDetails] = useState<Record<number, Record<string, unknown> | null | 'loading' | 'error'>>({})

  function toggle(id: number) {
    if (open === id) {
      setOpen(null)
      return
    }
    setOpen(id)
    if (details[id] !== undefined && details[id] !== 'error') return
    setDetails((d) => ({ ...d, [id]: 'loading' }))
    fetchAuditDetails(id)
      .then((value) => setDetails((d) => ({ ...d, [id]: value })))
      .catch(() => setDetails((d) => ({ ...d, [id]: 'error' })))
  }

  // Wait for a pause in typing before asking the database.
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(query), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  // Any change of filter goes back to the first page.
  useEffect(() => {
    setPage(0)
  }, [group, action, search, from, to])

  // Only one page of lines is ever loaded; the database filters and counts.
  useEffect(() => {
    let cancelled = false
    setData(null)
    fetchAuditPage({ group, action, search, from, to, page })
      .then((result) => {
        if (cancelled) return
        setData(result)
        setError(null)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [group, action, search, from, to, page])

  const visible = data?.entries ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / AUDIT_PAGE_SIZE)) : 1

  return (
    <div>
      <PageHeader title="Audit Log" subtitle="Who changed what, and when. Admins only; nobody can edit or delete these lines." />

      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        {permissions.map((p) => (
          <Card key={p.role} className="p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <ShieldCheck className="size-4 text-slate-500" aria-hidden /> {p.role} <Badge tone={p.tone}>{p.role.toLowerCase()}</Badge>
            </p>
            <p className="mt-1 text-xs text-slate-600">{p.can}</p>
          </Card>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Filter">
          {filters.map((f) => (
            <button
              key={f.key}
              role="tab"
              aria-selected={group === f.key}
              onClick={() => setGroup(f.key)}
              className={cn('rounded-md px-3 py-1.5 text-sm', group === f.key ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
            >
              {f.label}
            </button>
          ))}
        </div>
        <p className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
          {(['red', 'green', 'amber', 'blue'] as const).map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2 rounded-full', dot[t].split(' ')[0])} />
              {{ red: 'Edit or deletion', green: 'Payment or new sale', amber: 'Credit given', blue: 'Routine progress' }[t]}
            </span>
          ))}
        </p>
      </div>

      <Card className="mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <Input placeholder="Search the summary…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the audit log" />
          </div>
          <select
            value={action}
            onChange={(e) => setAction(e.target.value as AuditAction | 'all')}
            aria-label="Filter by action"
            className="h-10 rounded-lg bg-slate-100 px-3 text-sm focus:outline-none"
          >
            {actions.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="h-10 min-w-0 flex-1 rounded-lg bg-slate-100 px-2 text-sm" />
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="h-10 min-w-0 flex-1 rounded-lg bg-slate-100 px-2 text-sm" />
          </div>
        </div>
      </Card>

      <ErrorNote message={error} />

      {!data ? (
        !error && <PageLoader />
      ) : visible.length === 0 ? (
        <Card className="py-12 text-center text-sm text-slate-500">Nothing logged here yet.</Card>
      ) : (
        <Card className="p-0">
          <ol className="divide-y divide-slate-200/70">
            {visible.map((e) => {
              const tone = auditTone(e)
              const expanded = open === e.id
              const loaded = details[e.id]
              const values = loaded && typeof loaded === 'object' ? Object.entries(loaded) : []
              return (
                <li key={e.id} className="flex gap-3 px-5 py-3.5">
                  <span className={cn('mt-1.5 size-2.5 shrink-0 rounded-full ring-4', dot[tone])} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{e.summary}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <UserRound className="size-3.5" aria-hidden /> {e.actorName}
                      </span>
                      {e.actorRole && <Badge tone={e.actorRole === 'admin' ? 'blue' : 'slate'}>{e.actorRole}</Badge>}
                      <span>{formatDateTime(e.createdAt)}</span>
                      <button type="button" className="font-medium text-blue-700 hover:underline" aria-expanded={expanded} onClick={() => toggle(e.id)}>
                        {expanded ? 'Hide details' : e.action === 'update' ? 'Show changes' : 'Show record'}
                      </button>
                    </p>
                    {expanded && (
                      <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 p-2 font-mono text-xs break-all text-slate-700">
                        {loaded === 'loading' && <li>Loading…</li>}
                        {loaded === 'error' && <li className="text-red-700">Could not load the details. Close and open the line to try again.</li>}
                        {(loaded === null || (typeof loaded === 'object' && values.length === 0)) && <li>No details were saved for this line.</li>}
                        {values.map(([field, value]) => {
                          if (e.action !== 'update') return <li key={field}>{field}: {formatValue(value)}</li>
                          const c = value as { from?: unknown; to?: unknown }
                          return (
                            <li key={field}>
                              {field}: <span className="text-red-700">{formatValue(c.from)}</span> to <span className="text-green-700">{formatValue(c.to)}</span>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </Card>
      )}

      {data && data.total > AUDIT_PAGE_SIZE && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {page + 1} of {pages} ({data.total} lines)
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              Newer
            </Button>
            <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
              Older
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
