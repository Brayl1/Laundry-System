import { useEffect, useState, type FormEvent } from 'react'
import { ImageUp, Pencil, Plus, QrCode, Trash2 } from 'lucide-react'
import { Button, ErrorNote, FadeIn, Input, Modal, PageHeader, PageLoader } from '@/shared/ui'
import { useLoad } from '@/shared/hooks/useLoad'
import { cn } from '@/shared/cn'
import { checkQrImage, createQrAccount, deleteQrAccount, fetchQrAccounts, updateQrAccount, type QrAccount } from '@/features/payments/qr'
import { useSaveState } from './useSaveState'

/**
 * Admin page for the shop's payment QR codes. Each active code is offered when a cashier chooses QR as the payment
 * method, and its picture is shown for the customer to scan.
 */
export function PaymentQrPage() {
  const accounts = useLoad(fetchQrAccounts)
  // null: closed; 'new': adding; a QR code: editing that one.
  const [editing, setEditing] = useState<QrAccount | 'new' | null>(null)
  const [removing, setRemoving] = useState<QrAccount | null>(null)
  const { error, run } = useSaveState()

  const toggle = (a: QrAccount) => run(() => updateQrAccount(a, { active: !a.active })).then((ok) => {
      if (ok) void accounts.reload()
    })

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Payment QR"
        subtitle="The QR codes customers scan to pay. Active ones appear when the cashier chooses QR."
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
            Add QR code
          </Button>
        }
      />
      <ErrorNote message={accounts.error ?? error} />

      {!accounts.data ? (
        !accounts.error && <PageLoader />
      ) : accounts.data.length === 0 ? (
        <FadeIn index={0}>
          <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-slate-200 bg-white px-6 py-12 text-center">
            <QrCode className="size-10 text-slate-500" aria-hidden />
            <h2 className="mt-3 font-medium text-slate-900">No QR codes yet</h2>
            <p className="mt-1 max-w-sm text-sm text-slate-600">
              Add the shop's GCash, Maya or bank QR. Save the QR picture from the app, then upload it here.
            </p>
            <Button className="mt-5" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
              Add QR code
            </Button>
          </div>
        </FadeIn>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.data.map((a, i) => (
            <li key={a.id}>
            <FadeIn index={i} className="h-full">
              <article className={cn('flex h-full flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm', !a.active && 'bg-slate-50')}>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-medium text-slate-900">{a.name}</h2>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-xs font-medium',
                      a.active ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-slate-700',
                    )}
                  >
                    {a.active ? 'On at the till' : 'Off'}
                  </span>
                </div>
                <img
                  src={a.imageUrl}
                  alt={`${a.name} QR code`}
                  className={cn('mx-auto my-4 aspect-square w-full max-w-48 rounded-lg object-contain', !a.active && 'opacity-50')}
                />
                <div className="mt-auto flex items-center gap-2">
                  <label className="mr-auto flex min-h-10 cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={a.active} onChange={() => void toggle(a)} className="size-4 accent-slate-900" />
                    Use at the till
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditing(a)}
                    className="inline-flex size-10 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    aria-label={`Edit ${a.name}`}
                  >
                    <Pencil className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoving(a)}
                    className="inline-flex size-10 items-center justify-center rounded-md text-slate-600 hover:bg-red-50 hover:text-red-700"
                    aria-label={`Remove ${a.name}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </article>
            </FadeIn>
            </li>
          ))}
        </ul>
      )}

      <QrForm
        key={editing === 'new' ? 'new' : (editing?.id ?? 'closed')}
        account={editing}
        nextSort={(accounts.data?.length ?? 0) + 1}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          void accounts.reload()
        }}
      />
      <RemoveQr
        account={removing}
        onClose={() => setRemoving(null)}
        onRemoved={() => {
          setRemoving(null)
          void accounts.reload()
        }}
      />
    </div>
  )
}

function QrForm({
  account,
  nextSort,
  onClose,
  onSaved,
}: {
  account: QrAccount | 'new' | null
  nextSort: number
  onClose: () => void
  onSaved: () => void
}) {
  const existing = account && account !== 'new' ? account : null
  const [name, setName] = useState(existing?.name ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const { saving, error, run } = useSaveState()

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function pick(f: File | undefined) {
    if (!f) return
    const problem = checkQrImage(f)
    setFileError(problem)
    setFile(problem ? null : f)
  }

  const shown = preview ?? existing?.imageUrl ?? null
  const valid = name.trim().length > 0 && name.trim().length <= 40 && (existing !== null || file !== null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    const ok = await run(() =>
      existing ? updateQrAccount(existing, { name: name !== existing.name ? name : undefined, file }) : createQrAccount(name, file!, nextSort),
    )
    if (ok) onSaved()
  }

  return (
    <Modal open={account !== null} onClose={onClose} title={existing ? `Edit ${existing.name}` : 'Add QR code'}>
      <form onSubmit={save} className="space-y-4">
        <Input label="Name" placeholder="e.g. GCash, Maya, BPI" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} required autoFocus />

        <div>
          <span className="block text-sm font-medium text-slate-800">QR picture</span>
          <label
            className={cn(
              'mt-1.5 flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed p-4 text-center',
              'border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 focus-within:border-blue-600',
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              pick(e.dataTransfer.files[0])
            }}
          >
            {shown ? (
              <img src={shown} alt="QR code preview" className="aspect-square w-full max-w-44 rounded-lg object-contain" />
            ) : (
              <ImageUp className="size-8 text-slate-500" aria-hidden />
            )}
            <span className="mt-2 text-sm font-medium text-blue-700">{shown ? 'Choose another picture' : 'Choose a picture'}</span>
            <span className="text-xs text-slate-500">PNG, JPG or WebP, up to 2 MB. You can also drop it here.</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {existing && file && <p className="mt-1.5 text-xs text-slate-600">The new picture replaces the old one when you save.</p>}
          {fileError && <p className="mt-1.5 text-xs text-red-700">{fileError}</p>}
        </div>

        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving} disabled={!valid}>
            {existing ? 'Save changes' : 'Add QR code'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function RemoveQr({ account, onClose, onRemoved }: { account: QrAccount | null; onClose: () => void; onRemoved: () => void }) {
  const { saving, error, run } = useSaveState()
  return (
    <Modal open={account !== null} onClose={onClose} title={`Remove ${account?.name ?? 'QR code'}?`}>
      <p className="text-sm text-slate-700">
        It will no longer be offered at the till. Past payments keep showing that they went to {account?.name}. To hide it
        for a while instead, untick <strong>Use at the till</strong>.
      </p>
      <ErrorNote message={error} />
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={saving}>
          Keep it
        </Button>
        <Button
          variant="danger"
          loading={saving}
          onClick={() => {
            if (account) void run(() => deleteQrAccount(account.id)).then((ok) => ok && onRemoved())
          }}
        >
          Remove
        </Button>
      </div>
    </Modal>
  )
}
