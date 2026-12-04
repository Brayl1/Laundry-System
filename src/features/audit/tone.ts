export type AuditAction = 'create' | 'update' | 'delete'

export interface AuditEntry {
  id: number
  createdAt: string
  action: AuditAction
  entity: string
  summary: string
  /** create: the new row; delete: the old row; update: { column: { from, to } }. */
  details: Record<string, unknown> | null
  actorName: string
  actorRole: 'admin' | 'cashier' | null
}

export type AuditTone = 'red' | 'green' | 'amber' | 'blue' | 'slate'

/**
 * Colour code: red for deletions and edits (anything that rewrites a record), green for money received
 * and finished work, amber for credit given, blue for routine progress.
 */
export function auditTone(e: Pick<AuditEntry, 'action' | 'entity' | 'summary' | 'details'>): AuditTone {
  if (e.action === 'delete') return 'red'
  if (e.entity === 'order_payments') return 'green'
  if (e.entity === 'ledger_entries') return e.summary.startsWith('Recorded') ? 'green' : e.summary.startsWith('Reversed') ? 'red' : 'amber'
  if (e.entity === 'stock_movements') return e.summary.startsWith('Stock restock') ? 'green' : 'slate'
  if (e.entity === 'orders') {
    if (e.action === 'create') return 'green'
    // The list is loaded without details (issue #12); the summary says what changed.
    if (e.details === null) return /: \w+ to \w+$| stored at /.test(e.summary) ? 'blue' : 'red'
    const changed = Object.keys(e.details)
    const onlyStatusOrShelf = changed.length > 0 && changed.every((k) => k === 'status' || k === 'shelf_location' || k === 'shelf_bin_id' || k === 'shelf_note')
    return onlyStatusOrShelf ? 'blue' : 'red'
  }
  return e.action === 'update' ? 'red' : 'slate'
}
