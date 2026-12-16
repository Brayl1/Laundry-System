import { useEffect, useState, type FormEvent } from 'react'
import { Button, ErrorNote, Input, Modal } from '@/shared/ui'
import { addCustomer, updateCustomer, type CustomerInput, type CustomerStat } from './api'

interface CustomerFormModalProps {
  /** `null` adds a new customer; a customer edits that one. `undefined` keeps the dialog closed. */
  customer: CustomerStat | null | undefined
  onClose: () => void
  onSaved: () => void
}

const empty: CustomerInput = { name: '', phone: '', address: '' }

export function CustomerFormModal({ customer, onClose, onSaved }: CustomerFormModalProps) {
  const open = customer !== undefined
  const [values, setValues] = useState<CustomerInput>(empty)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setValues(customer ? { name: customer.name, phone: customer.phone, address: customer.address ?? '' } : empty)
    setError(null)
  }, [open, customer])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      if (customer) await updateCustomer(customer.id, values)
      else await addCustomer(values)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={customer ? 'Edit customer' : 'Add customer'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input label="Name" value={values.name} maxLength={80} onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} required autoFocus />
        <Input
          label="Phone"
          type="tel"
          inputMode="tel"
          value={values.phone}
          maxLength={20}
          placeholder="09XX XXX XXXX"
          onChange={(e) => setValues((v) => ({ ...v, phone: e.target.value }))}
          required
        />
        <Input label="Address (optional)" value={values.address} maxLength={100} onChange={(e) => setValues((v) => ({ ...v, address: e.target.value }))} />
        <ErrorNote message={error} />
        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {customer ? 'Save' : 'Add customer'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
