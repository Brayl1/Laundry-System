import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, MessageSquare, Plus, Search, Undo2, Wallet } from 'lucide-react'
import { formatDateTime, localDateKey, peso } from '@/lib/format'
import { cn } from '@/shared/cn'
import { useLoad } from '@/shared/hooks/useLoad'
import { Badge, Button, Card, ErrorNote, Input, Modal, PageHeader, PageLoader } from '@/shared/ui'
import { getShopName, reminderMessage, sendSms } from '@/features/notifications'
import { searchCustomers } from '@/features/transaction/api'
import { StatTile } from '@/features/reports/StatTile'
import { addLedgerEntry, fetchLedger, fetchLedgerEntries, reverseLedgerEntry, type LedgerEntryWithReversal } from './api'
import { totalOutstanding, type CustomerLedger, type CustomerRef, type LedgerKind } from './calc'

const integer = (n: number) => Math.round(n).toString()

interface EntryTarget {
  kind: LedgerKind
  customerId: string | null
}

export function LedgerPage() {
  const ledger = useLoad(fetchLedger)
  const [query, setQuery] = useState('')
  const [entryFor, setEntryFor] = useState<EntryTarget | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [reminding, setReminding] = useState<string | null>(null)

  const ledgers = ledger.data?.ledgers ?? []
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return ledgers.filter((l) => !q || l.name.toLowerCase().includes(q) || l.phone.includes(q))
  }, [ledgers, query])
  const owing = ledgers.filter((l) => l.balance > 0)
  const history = ledgers.find((l) => l.id === historyId) ?? null

  async function remind(l: CustomerLedger) {
    setReminding(l.id)
    setNotice(null)
    const shop = await getShopName()
    const result = await sendSms({
      to: l.phone,
      kind: 'reminder',
      customerId: l.id,
      message: reminderMessage({ shop, name: l.name.split(' ')[0], balance: l.balance, dueDate: l.nextDue }),
    })
    setNotice(result.ok ? { tone: 'ok', text: `Reminder sent to ${l.name}.` } : { tone: 'error', text: result.error })
    setReminding(null)
  }

  return (
    <div>
      <PageHeader
        title="Credit Ledger"
        subtitle="Utang tracker: running balances, partial payments and due dates"
        actions={
          <Button variant="blue" icon={<Plus className="size-4" />} onClick={() => setEntryFor({ kind: 'charge', customerId: null })}>
            New entry
          </Button>
        }
      />

      <div className="mb-4 space-y-3">
        <ErrorNote message={ledger.error} />
        {notice && (
          <p role="status" className={cn('rounded-lg px-3 py-2 text-sm', notice.tone === 'ok' ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
            {notice.text}
          </p>
        )}
      </div>

      {!ledger.data ? (
        !ledger.error && <PageLoader />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <StatTile index={0} label="Credit outstanding" value={totalOutstanding(ledgers)} format={peso} caption="credit ledger only; unpaid orders are on Reports" icon={<Wallet />} tone="bg-red-100 text-red-700" />
            <StatTile index={1} label="Customers with a balance" value={owing.length} format={integer} icon={<Wallet />} tone="bg-amber-100 text-amber-700" />
            <StatTile index={2} label="Overdue" value={ledgers.filter((l) => l.overdue).length} format={integer} icon={<AlertTriangle />} tone="bg-red-100 text-red-700" />
          </div>

          <Card className="p-4">
            <Input icon={<Search />} placeholder="Search by name or phone…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search ledger" />
          </Card>

          {visible.length === 0 ? (
            <Card className="py-12 text-center text-sm text-slate-500">
              {ledgers.length === 0 ? 'No open credit accounts. Use New entry for an old account that is not part of an order. Unpaid orders are collected from the orders list.' : 'Nobody matches your search.'}
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full min-w-[46rem] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    {['Customer', 'Balance', 'Next due', 'Actions'].map((c) => (
                      <th key={c} scope="col" className="px-4 py-3 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((l) => (
                    <tr key={l.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => setHistoryId(l.id)} className="text-left font-medium text-slate-900 hover:underline">
                          {l.name}
                        </button>
                        <p className="font-mono text-xs text-slate-500">{l.phone}</p>
                      </td>
                      <td className={cn('px-4 py-3 font-medium tabular-nums', l.balance > 0 ? 'text-red-700' : 'text-green-700')}>
                        {l.balance > 0 ? peso(l.balance) : l.balance < 0 ? `${peso(-l.balance)} credit` : 'Settled'}
                      </td>
                      <td className="px-4 py-3">
                        {l.nextDue ? (
                          <span className="inline-flex items-center gap-2">
                            {l.nextDue}
                            {l.overdue && <Badge tone="red">Overdue</Badge>}
                          </span>
                        ) : (
                          <span className="text-slate-500">None</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => setEntryFor({ kind: 'charge', customerId: l.id })}>
                            Charge
                          </Button>
                          <Button size="sm" variant="success" onClick={() => setEntryFor({ kind: 'payment', customerId: l.id })}>
                            Payment
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={<MessageSquare className="size-3.5" />}
                            disabled={l.balance <= 0}
                            loading={reminding === l.id}
                            onClick={() => remind(l)}
                          >
                            Remind
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <EntryModal
        target={entryFor}
        customers={ledger.data?.customers ?? []}
        onClose={() => setEntryFor(null)}
        onSaved={() => {
          setEntryFor(null)
          void ledger.reload()
        }}
      />
      <HistoryModal ledger={history} onClose={() => setHistoryId(null)} onChanged={() => void ledger.reload()} />
    </div>
  )
}

interface EntryModalProps {
  target: EntryTarget | null
  customers: { id: string; name: string; phone: string }[]
  onClose: () => void
  onSaved: () => void
}

function EntryModal({ target, customers, onClose, onSaved }: EntryModalProps) {
  return (
    <Modal open={target !== null} onClose={onClose} title={target?.kind === 'payment' ? 'Record a payment' : 'Add a credit charge'}>
      {target && <EntryForm key={`${target.kind}-${target.customerId}`} target={target} customers={customers} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  )
}

function EntryForm({ target, customers, onClose, onSaved }: Omit<EntryModalProps, 'target'> & { target: EntryTarget }) {
  const [kind, setKind] = useState<LedgerKind>(target.kind)
  const [picked, setPicked] = useState<CustomerRef | null>(customers.find((c) => c.id === target.customerId) ?? null)
  const [search, setSearch] = useState('')
  const [results, setResults] = useState<CustomerRef[]>([])
  const customerId = picked?.id ?? ''

  // Customers are searched in the database as you type; the whole customer list is never loaded.
  useEffect(() => {
    if (picked || !search.trim()) {
      setResults([])
      return
    }
    const timer = window.setTimeout(() => {
      searchCustomers(search)
        .then(setResults)
        .catch(() => setResults([]))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search, picked])
  const [amount, setAmount] = useState('')
  const [dueDate, setDueDate] = useState(localDateKey(new Date(Date.now() + 7 * 86_400_000)))
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const value = Number(amount)
  const valid = customerId !== '' && Number.isFinite(value) && value > 0

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await addLedgerEntry({ customerId, kind, amount: Math.round(value * 100) / 100, dueDate: dueDate || null, note })
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the entry')
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Entry type" className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
        {(['charge', 'payment'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={cn('rounded-md py-1.5 text-sm font-medium', kind === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
          >
            {k === 'charge' ? 'Credit charge' : 'Payment'}
          </button>
        ))}
      </div>

      <div className="space-y-1.5">
        <span className="block text-sm font-medium text-slate-800">Customer</span>
        {picked ? (
          <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-sm">
            <span>
              {picked.name} <span className="font-mono text-xs text-slate-500">({picked.phone})</span>
            </span>
            {target.customerId === null && (
              <button type="button" onClick={() => setPicked(null)} className="text-xs font-medium text-blue-700 hover:underline">
                Change
              </button>
            )}
          </div>
        ) : (
          <>
            <Input icon={<Search />} placeholder="Search by name or phone…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Find customer" />
            {results.length > 0 && (
              <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                {results.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setPicked(c)} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                      {c.name} <span className="font-mono text-xs text-slate-500">({c.phone})</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {search.trim() !== '' && results.length === 0 && <p className="text-xs text-slate-500">No customer found. Add them from New Transaction first.</p>}
          </>
        )}
      </div>

      <Input label="Amount (PHP)" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {kind === 'charge' && <Input label="Due date" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
      <Input label="Note (optional)" maxLength={200} placeholder="e.g. 2 comforters, will pay on payday" value={note} onChange={(e) => setNote(e.target.value)} />
      <ErrorNote message={error} />

      <div className="grid grid-cols-2 gap-3 pt-1">
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant={kind === 'payment' ? 'success' : 'blue'} loading={saving} disabled={!valid} onClick={save}>
          {kind === 'payment' ? 'Record payment' : 'Add charge'}
        </Button>
      </div>
    </div>
  )
}

function HistoryModal({ ledger, onClose, onChanged }: { ledger: CustomerLedger | null; onClose: () => void; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null)
  // Only this customer's entries are loaded, when the history opens (issue #13).
  const [entries, setEntries] = useState<LedgerEntryWithReversal[] | null>(null)
  const [version, setVersion] = useState(0)
  const customerId = ledger?.id ?? null

  useEffect(() => {
    if (!customerId) return
    let cancelled = false
    setEntries(null)
    fetchLedgerEntries(customerId)
      .then((rows) => !cancelled && setEntries(rows))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [customerId, version])

  const charged = (entries ?? []).filter((e) => e.kind === 'charge').reduce((s, e) => s + e.amount, 0)
  const paid = (entries ?? []).filter((e) => e.kind === 'payment').reduce((s, e) => s + e.amount, 0)

  // A wrong entry is cancelled by a reversing entry; both stay in the ledger (issue #16).
  async function reverse(id: string) {
    const note = window.prompt('Reverse this entry? A matching entry of the opposite kind is added, and both stay in the ledger and the audit log.\n\nReason (optional):')
    if (note === null) return
    try {
      await reverseLedgerEntry(id, note)
      setError(null)
      setVersion((v) => v + 1)
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reverse the entry')
    }
  }

  return (
    <Modal open={ledger !== null} onClose={onClose} title={ledger ? `${ledger.name}'s ledger` : 'Ledger'} className="max-w-lg">
      {ledger && (
        <div className="space-y-3">
          <dl className="grid grid-cols-3 gap-2 text-center text-sm">
            {[
              ['Charged', peso(charged)],
              ['Paid', peso(paid)],
              ['Balance', peso(ledger.balance)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-2">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <ErrorNote message={error} />
          {!entries && !error && <PageLoader />}
          <ul className="max-h-72 space-y-1.5 overflow-y-auto">
            {(entries ?? []).map((e) => (
              <li key={e.id} className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2 text-sm">
                <Badge tone={e.kind === 'payment' ? 'green' : 'yellow'}>{e.kind === 'payment' ? 'Payment' : 'Charge'}</Badge>
                <div className="min-w-0 flex-1">
                  <p className={cn('font-medium tabular-nums', e.reversed && 'text-slate-500 line-through')}>
                    {peso(e.amount)}
                    {e.reversesId && <span className="ml-2 text-xs font-normal text-slate-500">reversal</span>}
                    {e.reversed && <span className="ml-2 text-xs font-normal text-slate-500 no-underline">reversed</span>}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {formatDateTime(e.createdAt)}
                    {e.dueDate ? `, due ${e.dueDate}` : ''}
                    {e.note ? `, ${e.note}` : ''}
                  </p>
                </div>
                {!e.reversed && !e.reversesId && (
                  <button
                    type="button"
                    onClick={() => reverse(e.id)}
                    className="inline-flex size-10 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600"
                    aria-label="Reverse entry"
                    title="Reverse this entry (admin)"
                  >
                    <Undo2 className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  )
}
