import { useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Pencil, Plus, Trash2, WashingMachine, X } from 'lucide-react'
import type { Machine, MachineStatus } from '@/lib/types'
import { Badge, Button, Card, ConfirmModal, ErrorNote, Input, type BadgeTone } from '@/shared/ui'
import { createMachine, deleteMachine, updateMachine, updateMachineStatus } from './api'
import { useSaveState } from './useSaveState'

export const machineStatusMeta: Record<MachineStatus, { label: string; tone: BadgeTone }> = {
  idle: { label: 'Idle', tone: 'green' },
  reserved: { label: 'Reserved', tone: 'yellow' },
  in_use: { label: 'In use', tone: 'blue' },
  maintenance: { label: 'Maintenance', tone: 'red' },
}

interface MachinesManagerProps {
  machines: Machine[]
  editable: boolean
  onChanged: () => void
}

export function MachinesManager({ machines, editable, onChanged }: MachinesManagerProps) {
  const [label, setLabel] = useState('')
  const [machineType, setMachineType] = useState<'washer' | 'dryer'>('washer')
  const { saving, error, run } = useSaveState()
  const [editing, setEditing] = useState<{ id: string; label: string; machineType: 'washer' | 'dryer' } | null>(null)
  const [deleting, setDeleting] = useState<Machine | null>(null)

  async function saveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const target = editing
    const ok = await run(() => updateMachine(target.id, { label: target.label, machineType: target.machineType }))
    if (ok) {
      setEditing(null)
      onChanged()
    }
  }

  const act = (action: () => Promise<void>) => run(action).then((ok) => ok && onChanged())

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    const ok = await run(() => createMachine(label, machineType))
    if (ok) {
      setLabel('')
      onChanged()
    }
  }

  return (
    <Card title="Machines">
      <ul className="grid gap-2 sm:grid-cols-2">
        <AnimatePresence initial={false}>
          {machines.map((m) => (
            <motion.li
              key={m.id}
              layout
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="rounded-lg border border-slate-200 px-3 py-2"
            >
              {editing?.id === m.id ? (
                <form onSubmit={saveEdit} className="flex flex-wrap items-center gap-2">
                  <input
                    value={editing.label}
                    onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                    aria-label="Machine label"
                    required
                    autoFocus
                    className="h-9 min-w-0 flex-1 rounded-md bg-slate-100 px-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-200"
                  />
                  <select
                    value={editing.machineType}
                    onChange={(e) => setEditing({ ...editing, machineType: e.target.value as 'washer' | 'dryer' })}
                    aria-label="Machine type"
                    className="h-9 rounded-md bg-slate-100 px-2 text-sm focus:outline-none"
                  >
                    <option value="washer">Washer</option>
                    <option value="dryer">Dryer</option>
                  </select>
                  <button type="submit" className="inline-flex size-9 items-center justify-center rounded-md text-green-700 hover:bg-green-50" aria-label="Save machine">
                    <Check className="size-4" />
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100" aria-label="Cancel edit">
                    <X className="size-4" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <WashingMachine className="size-5 shrink-0 text-slate-500" aria-hidden />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-sm text-slate-900">{m.label}</span>
                    <span className="block text-xs text-slate-500 capitalize">{m.machine_type}</span>
                  </span>
                  {editable ? (
                    <select
                      value={m.status}
                      onChange={(e) => act(() => updateMachineStatus(m.id, e.target.value as MachineStatus))}
                      aria-label={`Status of ${m.label}`}
                      className="w-24 shrink-0 rounded-md bg-slate-100 px-1.5 py-1 text-xs focus:outline-none"
                    >
                      {Object.entries(machineStatusMeta).map(([value, meta]) => (
                        <option key={value} value={value}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Badge tone={machineStatusMeta[m.status].tone}>{machineStatusMeta[m.status].label}</Badge>
                  )}
                  {editable && (
                    <>
                      <button
                        type="button"
                        onClick={() => setEditing({ id: m.id, label: m.label, machineType: m.machine_type as 'washer' | 'dryer' })}
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        aria-label={`Edit ${m.label}`}
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(m)}
                        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600"
                        aria-label={`Delete ${m.label}`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {editable && (
        <form onSubmit={handleAdd} className="mt-4 grid grid-cols-[1fr_auto_auto] items-end gap-2">
          <Input label="New machine" placeholder={machineType === 'dryer' ? 'e.g. Dryer 1' : 'e.g. Washer 5'} value={label} onChange={(e) => setLabel(e.target.value)} required />
          <select
            value={machineType}
            onChange={(e) => setMachineType(e.target.value as 'washer' | 'dryer')}
            aria-label="Machine type"
            className="h-10 rounded-lg bg-slate-100 px-3 text-sm focus:outline-none"
          >
            <option value="washer">Washer</option>
            <option value="dryer">Dryer</option>
          </select>
          <Button type="submit" variant="outline" icon={<Plus className="size-4" />} loading={saving} aria-label="Add machine" />
        </form>
      )}
      <div className="mt-3">
        <ErrorNote message={error} />
      </div>
      <ConfirmModal
        open={deleting !== null}
        title="Delete machine"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return
          await deleteMachine(deleting.id)
          onChanged()
        }}
      >
        <p>
          Delete <strong>{deleting?.label}</strong>? Past orders keep showing the machine they used.
        </p>
      </ConfirmModal>
    </Card>
  )
}
