import { describe, expect, it } from 'vitest'
import { auditTone } from './tone'

const base = { action: 'update' as const, entity: 'orders', summary: '', details: null }

describe('auditTone', () => {
  it('colours deletions red', () => {
    expect(auditTone({ ...base, action: 'delete' })).toBe('red')
  })

  it('separates payments (green) from credit given (amber)', () => {
    expect(auditTone({ ...base, action: 'create', entity: 'ledger_entries', summary: 'Recorded payment of PHP 100' })).toBe('green')
    expect(auditTone({ ...base, action: 'create', entity: 'ledger_entries', summary: 'Added credit charge of PHP 100' })).toBe('amber')
  })

  it('treats status moves as routine but edits to money fields as red', () => {
    expect(auditTone({ ...base, details: { status: { from: 'pending', to: 'washing' } } })).toBe('blue')
    expect(auditTone({ ...base, details: { total: { from: 100, to: 10 } } })).toBe('red')
  })

  it('treats putting a bag on a shelf as routine', () => {
    expect(auditTone({ ...base, details: { shelf_bin_id: { from: null, to: 'bin-1' }, shelf_note: { from: null, to: 'blue bag' } } })).toBe('blue')
  })

  it('colours a recorded payment green', () => {
    expect(auditTone({ ...base, action: 'create', entity: 'order_payments', summary: 'Recorded payment of PHP 90.00' })).toBe('green')
  })

  it('colours settings and staff edits red', () => {
    expect(auditTone({ ...base, entity: 'settings' })).toBe('red')
  })

  it('reads the summary when details were not loaded (paged list, issue #12)', () => {
    expect(auditTone({ ...base, summary: 'Order ORD-1: pending to washing' })).toBe('blue')
    expect(auditTone({ ...base, summary: 'Order ORD-1 stored at Shelf 1, Bin A' })).toBe('blue')
    expect(auditTone({ ...base, summary: 'Edited order ORD-1' })).toBe('red')
  })

  it('colours a ledger reversal red and a restock green', () => {
    expect(auditTone({ ...base, action: 'create', entity: 'ledger_entries', summary: 'Reversed a ledger entry of PHP 100.00' })).toBe('red')
    expect(auditTone({ ...base, action: 'create', entity: 'stock_movements', summary: 'Stock restock of Detergent: 500' })).toBe('green')
  })
})
