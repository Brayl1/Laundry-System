import { db } from '@/lib/untyped'
import type { PaymentMethod } from '@/lib/types'

/**
 * Saves one later payment on an order (BR18, BR19): the rest of an unpaid or part-paid order, or the storage charge
 * at pickup. The database checks it is not more than the balance; payments are never edited or deleted.
 */
export async function recordPayment(p: { orderId: string; amount: number; method: PaymentMethod; referenceNo: string; qrAccountId?: string | null }): Promise<void> {
  const { error } = await db.rpc('record_payment', {
    p_order_id: p.orderId,
    p_amount: Math.round(p.amount * 100) / 100,
    p_method: p.method,
    p_reference: p.method === 'qr' ? p.referenceNo.trim() || null : null,
    p_qr_account_id: p.method === 'qr' ? (p.qrAccountId ?? null) : null,
  })
  if (error) throw new Error(error.message)
}
