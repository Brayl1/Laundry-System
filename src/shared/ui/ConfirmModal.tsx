import { useState, type ReactNode } from 'react'
import { Button } from './Button'
import { ErrorNote } from './misc'
import { Modal } from './Modal'

interface ConfirmModalProps {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel?: string
  onClose: () => void
  /** Throw to show the message and keep the dialog open. */
  onConfirm: () => Promise<void>
}

/** "Are you sure?" before a delete. Shows the server's reason when the delete is refused. */
export function ConfirmModal({ open, title, children, confirmLabel = 'Delete', onClose, onConfirm }: ConfirmModalProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function close() {
    if (busy) return
    setError(null)
    onClose()
  }

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        {children}
        <ErrorNote message={error} />
      </div>
    </Modal>
  )
}
