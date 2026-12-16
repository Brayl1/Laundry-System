import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, Banknote, MessageSquare, Pencil, Percent, Plus, QrCode, Search, Undo2, Wallet } from 'lucide-react'
import { formatDateTime, localDateKey, peso } from '@/lib/format'
import type { OrderDetail, PaymentMethod } from '@/lib/types'
import { cn } from '@/shared/cn'
import { useLoad } from '@/shared/hooks/useLoad'
import { Badge, Button, Card, ErrorNote, Input, Modal, PageHeader, PageLoader, StatusBadge } from '@/shared/ui'
import { getShopName, reminderMessage, sendSms } from '@/features/notifications'
import { fetchCustomerBalance, searchCustomers } from '@/features/transaction/api'
import { StatTile } from '@/features/reports/StatTile'
import { subscribeToOrders } from '@/features/orders'
import { QrPicker } from '@/features/payments/QrPicker'
import {
  accrueInterest,
  addLedgerEntry,
  fetchInterestRate,
  fetchLedger,
  fetchLedgerEntries,
  fetchUnpaidOrders,
  payCustomerBalance,
  reverseLedgerEntry,
  setInterestRate,
  type LedgerEntryWithReversal,
} from './api'
import { totalOutstanding, type CustomerLedger, type CustomerRef, type LedgerKind } from './calc'

const integer = (n: number) => Math.round(n).toString()

/** Adds any interest due today before reading balances, so they are always current. */
async function loadLedger() {
  await accrueInterest().catch(() => {
    // Interest not set up yet, or offline: still show the ledger.
  })
  return fetchLedger()
}

/** "1.5" not "1.500". */
const pctLabel = (n: number) => `${Number(n.toFixed(3))}%`

interface EntryTarget {
  kind: LedgerKind
  customerId: string | null
}

export function LedgerPage() {
  const ledger = useLoad(loadLedger)
  const interest = useLoad(fetchInterestRate)
  const [editingInterest, setEditingInterest] = useState(false)
  const reloadLedger = ledger.reload
  // Orders handed over unpaid, and payments made anywhere in the app, show up here without a refresh.
  useEffect(() => subscribeToOrders(() => void reloadLedger()), [reloadLedger])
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
        subtitle="Utang tracker: unpaid orders and old credit, running balances, partial payments and due dates"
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
            <StatTile index={0} label="Total owed" value={totalOutstanding(ledgers)} format={peso} caption="unpaid orders plus credit" icon={<Wallet />} tone="bg-red-100 text-red-700" />
            <StatTile index={1} label="Customers with a balance" value={owing.length} format={integer} icon={<Wallet />} tone="bg-amber-100 text-amber-700" />
            <StatTile index={2} label="Overdue" value={ledgers.filter((l) => l.overdue).length} format={integer} icon={<AlertTriangle />} tone="bg-red-100 text-red-700" />
          </div>

          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                <Percent className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">
                  Daily interest:{' '}
                  {interest.data === undefined || interest.data === null ? '…' : interest.data > 0 ? `${pctLabel(interest.data)} per day` : 'Off'}
                </p>
                <p className="text-xs text-slate-500">
                  {interest.data && interest.data > 0
                    ? `Added every day to everything a customer owes. ${peso(1000)} owed adds ${peso(Math.round(1000 * interest.data) / 100)} today, and tomorrow's interest counts today's too.`
                    : 'Turn it on to add a percentage to unpaid balances every day.'}
                </p>
              </div>
              <Button variant="outline" size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditingInterest(true)} disabled={interest.data === undefined || interest.data === null}>
                Edit
              </Button>
            </div>
            <ErrorNote message={interest.error} />
          </Card>

          <Card className="p-4">
            <Input icon={<Search />} placeholder="Search by name or phone…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search ledger" />
          </Card>

          {visible.length === 0 ? (
            <Card className="py-12 text-center text-sm text-slate-500">
              {ledgers.length === 0 ? 'Nobody owes the shop anything. A returning customer who leaves with an unpaid balance shows up here automatically. Use New entry for an old account that is not an order.' : 'Nobody matches your search.'}
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="stack-table w-full text-left text-sm md:min-w-[46rem]">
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
                      <td className="px-4 py-3">
                        <p className={cn('font-medium tabular-nums', l.balance > 0 ? 'text-red-700' : 'text-green-700')}>
                          {l.balance > 0 ? peso(l.balance) : l.balance < 0 ? `${peso(-l.balance)} credit` : 'Settled'}
                        </p>
                        {l.balance > 0 && (
                          <p className="text-xs text-slate-500">
                            {[
                              (l.orderBalance ?? 0) > 0 && `${peso(l.orderBalance ?? 0)} in ${l.openOrders} unpaid order${l.openOrders === 1 ? '' : 's'}`,
                              (l.creditBalance ?? 0) > 0 && `${peso(l.creditBalance ?? 0)} credit`,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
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
                          <Button size="sm" variant="success" disabled={l.balance <= 0} onClick={() => setEntryFor({ kind: 'payment', customerId: l.id })}>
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

      <InterestModal
        open={editingInterest}
        current={interest.data ?? 0}
        onClose={() => setEditingInterest(false)}
        onSaved={async (pct) => {
          setEditingInterest(false)
          await interest.reload()
          await ledger.reload()
          setNotice({ tone: 'ok', text: pct > 0 ? `Daily interest set to ${pctLabel(pct)}.` : 'Daily interest turned off.' })
        }}
      />

      <EntryModal
        target={entryFor}
        customers={ledger.data?.customers ?? []}
        onClose={() => setEntryFor(null)}
        onSaved={(message) => {
          setEntryFor(null)
          if (message) setNotice({ tone: 'ok', text: message })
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
  /** Called after saving, with a sentence to show when a payment was spread over orders and credit. */
  onSaved: (message?: string) => void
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
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [reference, setReference] = useState('')
  const [qrId, setQrId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What the picked customer owes in all (unpaid orders + credit), so a payment can be checked before saving.
  const [owed, setOwed] = useState<{ orders: number; credit: number; total: number } | null>(null)

  useEffect(() => {
    setOwed(null)
    if (!customerId) return
    let cancelled = false
    fetchCustomerBalance(customerId)
      .then((b) => !cancelled && setOwed({ orders: b.orderBalance, credit: b.creditBalance, total: b.totalOwed }))
      .catch(() => !cancelled && setOwed(null))
    return () => {
      cancelled = true
    }
  }, [customerId])

  const value = Number(amount)
  const tooMuch = kind === 'payment' && owed !== null && value > owed.total + 0.004
  const valid = customerId !== '' && Number.isFinite(value) && value > 0 && !tooMuch

  async function save() {
    setSaving(true)
    setError(null)
    try {
      const rounded = Math.round(value * 100) / 100
      if (kind === 'payment') {
        // One payment for everything they owe: oldest unpaid orders first, then the credit.
        const result = await payCustomerBalance({ customerId, amount: rounded, method, referenceNo: reference, note, qrAccountId: qrId })
        const parts = [
          ...result.orders.map((o) => `${peso(o.amount)} to ${o.code}`),
          ...(result.credit > 0 ? [`${peso(result.credit)} to credit`] : []),
        ]
        onSaved(`Payment of ${peso(rounded)} from ${picked?.name ?? 'the customer'} saved: ${parts.join(', ')}.`)
      } else {
        await addLedgerEntry({ customerId, kind, amount: rounded, dueDate: dueDate || null, note })
        onSaved()
      }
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

      {owed && owed.total > 0 && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          <div className="flex justify-between font-medium">
            <span>Owes in all</span>
            <span className="tabular-nums text-red-700">{peso(owed.total)}</span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {[owed.orders > 0 && `${peso(owed.orders)} unpaid orders`, owed.credit > 0 && `${peso(owed.credit)} credit`].filter(Boolean).join(' · ')}
          </p>
          {kind === 'payment' && (
            <button type="button" onClick={() => setAmount(owed.total.toFixed(2))} className="mt-1.5 min-h-6 text-xs font-medium text-blue-700 hover:underline">
              Pay it all ({peso(owed.total)})
            </button>
          )}
        </div>
      )}

      <Input label="Amount (PHP)" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      {tooMuch && <p className="-mt-2 text-xs text-red-700">That is more than they owe ({peso(owed?.total ?? 0)}).</p>}
      {kind === 'payment' && (
        <>
          <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2">
            {(
              [
                ['cash', 'Cash'],
                ['qr', 'QR'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={method === m}
                onClick={() => setMethod(m)}
                className={cn(
                  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 text-sm font-medium',
                  method === m ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-200 text-slate-700 hover:border-slate-300',
                )}
              >
                {m === 'cash' ? <Banknote className="size-4" aria-hidden /> : <QrCode className="size-4" aria-hidden />} {label}
              </button>
            ))}
          </div>
          {method === 'qr' && (
            <>
              <QrPicker value={qrId} onChange={setQrId} />
              <Input label="Reference no. (optional)" maxLength={50} value={reference} onChange={(e) => setReference(e.target.value)} />
            </>
          )}
          <p className="text-xs text-slate-500">The payment goes to their oldest unpaid order first, then to their credit.</p>
        </>
      )}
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
  const [unpaid, setUnpaid] = useState<OrderDetail[] | null>(null)
  const customerId = ledger?.id ?? null

  // Their unpaid orders, which count toward what they owe without being copied into the ledger.
  useEffect(() => {
    if (!customerId) return
    let cancelled = false
    setUnpaid(null)
    fetchUnpaidOrders(customerId)
      .then((rows) => !cancelled && setUnpaid(rows))
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [customerId, version])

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
              ['Unpaid orders', peso(ledger.orderBalance ?? 0)],
              ['Credit', peso(ledger.creditBalance ?? 0)],
              ['Owes in all', peso(Math.max(ledger.balance, 0))],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-2">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <ErrorNote message={error} />
          {unpaid && unpaid.length > 0 && (
            <section aria-labelledby="unpaid-heading">
              <h3 id="unpaid-heading" className="mb-1.5 text-xs font-medium tracking-wide text-slate-600 uppercase">
                Unpaid orders
              </h3>
              <ul className="space-y-1.5">
                {unpaid.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-lg border border-red-100 bg-red-50/50 px-3 py-2 text-sm">
                    <StatusBadge status={o.status} />
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-xs font-medium text-slate-900">{o.code}</p>
                      <p className="text-xs text-slate-500">
                        {formatDateTime(o.createdAt)}, paid {peso(o.amountPaid)} of {peso(o.total + o.storageCharge)}
                      </p>
                    </div>
                    <span className="font-medium tabular-nums text-red-700">{peso(o.balance)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(entries ?? []).length > 0 && (
            <h3 className="text-xs font-medium tracking-wide text-slate-600 uppercase">Credit entries</h3>
          )}
          {!entries && !error && <PageLoader />}
          <ul className="max-h-72 space-y-1.5 overflow-y-auto">
            {(entries ?? []).map((e) => (
              <li key={e.id} className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2 text-sm">
                <Badge tone={e.kind === 'payment' ? 'green' : e.interestFor ? 'red' : 'yellow'}>
                  {e.kind === 'payment' ? 'Payment' : e.interestFor ? 'Interest' : 'Charge'}
                </Badge>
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

function InterestModal({ open, current, onClose, onSaved }: { open: boolean; current: number; onClose: () => void; onSaved: (pct: number) => void }) {
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setValue(String(Number(current.toFixed(3))))
    setError(null)
  }, [open, current])

  const pct = Number(value)
  const valid = value.trim() !== '' && Number.isFinite(pct) && pct >= 0 && pct <= 100

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    setSaving(true)
    setError(null)
    try {
      await setInterestRate(pct)
      onSaved(pct)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Daily interest">
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Interest per day (%)"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={valid || value === '' ? undefined : 'Enter 0 to 100'}
          autoFocus
        />
        <p className="text-xs text-slate-500">
          {valid && pct > 0
            ? `Each day, ${pctLabel(pct)} of what a customer owes is added as an interest charge. A ${peso(1000)} balance grows to about ${peso(Math.round(1000 * Math.pow(1 + pct / 100, 30) * 100) / 100)} after 30 days unpaid.`
            : 'Set 0 to turn interest off. Interest already added stays; reverse an entry in the customer history to undo it.'}
        </p>
        <ErrorNote message={error} />
        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={!valid}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}
