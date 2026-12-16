import { describe, expect, it } from 'vitest'
import { paymentState } from './PaymentCell'

const created = '2026-12-05T03:50:06Z'
const order = (o: Partial<Parameters<typeof paymentState>[0]>) => ({ paymentMethod: null, amountPaid: 0, balance: 0, total: 500, storageCharge: 0, createdAt: created, ...o })

describe('paymentState', () => {
  it('paid at the counter shows the method', () => {
    expect(paymentState(order({ paymentMethod: 'cash', amountPaid: 500 }))).toMatchObject({ label: 'Paid', detail: 'Cash' })
  })
  it('credit settled later shows as credit paid', () => {
    expect(paymentState(order({ amountPaid: 500 })).label).toBe('Credit paid')
  })
  it('part paid shows what was paid and what is owed', () => {
    const s = paymentState(order({ amountPaid: 200, balance: 300 }))
    expect(s.label).toBe('Credit')
    expect(s.detail).toContain('300')
    expect(s.detail).toContain('200')
  })
  it('part paid at the counter and settled later shows both amounts', () => {
    const s = paymentState(order({ paymentMethod: 'cash', amountPaid: 320, total: 320 }), [
      { amount: 170, method: 'cash', createdAt: created },
      { amount: 150, method: 'cash', createdAt: '2026-12-16T07:16:46Z' },
    ])
    expect(s.label).toBe('Credit paid')
    expect(s.detail).toBe('₱170.00 at counter, ₱150.00 paid Dec 16')
  })

  it('nothing paid is unpaid', () => {
    expect(paymentState(order({ balance: 500 })).label).toBe('Unpaid')
  })
})
