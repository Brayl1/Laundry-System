import { describe, expect, it } from 'vitest'
import { initials, paidStatusLabel, paymentLabel, timeAgo } from './format'
import { shelfParts } from './orderDetail'

describe('timeAgo', () => {
  const now = new Date('2026-10-30T12:00:00Z').getTime()
  const ago = (ms: number) => new Date(now - ms).toISOString()

  it('rounds to minutes, hours and days', () => {
    expect(timeAgo(ago(20_000), now)).toBe('Just now')
    expect(timeAgo(ago(12 * 60_000), now)).toBe('12 min ago')
    expect(timeAgo(ago(3 * 3_600_000 + 5 * 60_000), now)).toBe('3 h ago')
    expect(timeAgo(ago(50 * 3_600_000), now)).toBe('2 d ago')
  })

  it('never goes negative when the clock is slightly behind the server', () => {
    expect(timeAgo(ago(-5_000), now)).toBe('Just now')
  })
})

describe('payment labels (BR18)', () => {
  it('names an order saved with no payment as unpaid', () => {
    expect(paymentLabel(null)).toBe('Unpaid')
    expect(paymentLabel('qr')).toBe('QR Code')
  })

  it('tells paid, part paid and unpaid apart', () => {
    expect(paidStatusLabel({ amountPaid: 80, balance: 0 })).toBe('Paid')
    expect(paidStatusLabel({ amountPaid: 30, balance: 50 })).toBe('Part paid')
    expect(paidStatusLabel({ amountPaid: 0, balance: 80 })).toBe('Unpaid')
  })
})

describe('initials', () => {
  it('takes the first and last name', () => {
    expect(initials('Maria dela Cruz')).toBe('MC')
    expect(initials('  ana  ')).toBe('AN')
    expect(initials('')).toBe('?')
  })
})

describe('shelfParts', () => {
  it('splits the place from the note', () => {
    expect(shelfParts({ shelfBinId: 'b1', shelfLocation: 'Shelf 1, Bin A · gisi sa likod', shelfNote: 'gisi sa likod' })).toEqual({ place: 'Shelf 1, Bin A', note: 'gisi sa likod' })
    expect(shelfParts({ shelfBinId: 'b1', shelfLocation: 'Shelf 2, Bin C', shelfNote: null })).toEqual({ place: 'Shelf 2, Bin C', note: null })
    expect(shelfParts({ shelfBinId: null, shelfLocation: 'by the door', shelfNote: 'by the door' })).toEqual({ place: null, note: 'by the door' })
    expect(shelfParts({ shelfBinId: null, shelfLocation: null, shelfNote: null })).toEqual({ place: null, note: null })
  })
})
