import type { CustomerType, OrderStatus, PaymentMethod, ServiceType } from './types'

const pesoFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function peso(amount: number, decimals = true): string {
  return decimals ? `₱${pesoFormat.format(amount)}` : `₱${Math.round(amount).toLocaleString('en-PH')}`
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatReceiptDate(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** yyyy-mm-dd in local time, used for grouping and file names. */
export function localDateKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export const customerTypeLabel: Record<CustomerType, string> = {
  'walk-in': 'Walk-in',
  returning: 'Returning',
}

export const serviceTypeLabel: Record<ServiceType, string> = {
  'self-service': 'Self-Service',
  'full-service': 'Full-Service',
}

export const paymentMethodLabel: Record<PaymentMethod, string> = {
  cash: 'Cash',
  qr: 'QR Code',
}

/** Display names follow Table 3 (BR4): Received, Washing, Drying, Ready, Claimed. The stored values stay the same. */
export const orderStatusLabel: Record<OrderStatus, string> = {
  pending: 'Received',
  washing: 'Washing',
  drying: 'Drying',
  done: 'Ready',
  claimed: 'Claimed',
}

/** "Cash", "QR Code", or "Unpaid" for an order saved with no payment at the counter. */
export function paymentLabel(method: PaymentMethod | null): string {
  return method ? paymentMethodLabel[method] : 'Unpaid'
}

/** Paid, Part paid or Unpaid, from what was paid against what is due. */
export function paidStatusLabel(o: { amountPaid: number; balance: number }): string {
  if (o.balance <= 0) return 'Paid'
  return o.amountPaid > 0 ? 'Part paid' : 'Unpaid'
}

/** "Just now", "12 min ago", "3 h ago", "2 d ago". */
export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return `${Math.floor(hours / 24)} d ago`
}

/** Two letters for a customer badge: "Maria Santos" -> "MS", "Ana" -> "AN". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
