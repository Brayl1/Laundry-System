import { supabase, unwrap } from '@/lib/supabase'
import { db } from '@/lib/untyped'
import { mapOrderDetail } from '@/lib/orderDetail'
import type { Addon, Customer, CustomerType, Machine, OrderDetail, PaymentMethod, ServiceType } from '@/lib/types'

export interface PricingData {
  pricePerKg: number
  addons: Addon[]
  machines: Machine[]
}

export async function fetchPricing(): Promise<PricingData> {
  const [settings, addons, machines] = await Promise.all([
    supabase.from('settings').select('price_per_kg').eq('id', 1).single(),
    supabase.from('addons').select('*').eq('active', true).is('deleted_at', null).order('sort'),
    supabase.from('machines').select('*').is('deleted_at', null).order('label'),
  ])
  return {
    pricePerKg: Number(unwrap(settings).price_per_kg),
    addons: unwrap(addons).map((a) => ({ ...a, price: Number(a.price) })),
    // Dryers are recorded later, when an order moves to drying. Only washers can be reserved at the counter.
    machines: unwrap(machines).filter((m) => m.machine_type !== 'dryer'),
  }
}

export async function searchCustomers(query: string): Promise<Customer[]> {
  const q = query.trim().replace(/[%,()]/g, '')
  if (!q) return []
  return unwrap(
    await supabase.from('customers').select('*').or(`name.ilike.%${q}%,phone.ilike.%${q}%`).order('name').limit(6),
  )
}

export interface CustomerBalance {
  orderBalance: number
  creditBalance: number
  /** Unpaid order balances plus credit ledger balance, each counted once (BR22). */
  totalOwed: number
}

/** What a customer still owes: one query on the customer_balances view (BR22). */
export async function fetchCustomerBalance(customerId: string): Promise<CustomerBalance> {
  const { data, error } = await db.from('customer_balances').select('order_balance, credit_balance, total_owed').eq('customer_id', customerId).maybeSingle()
  if (error) throw new Error(error.message)
  return {
    orderBalance: Number(data?.order_balance ?? 0),
    creditBalance: Number(data?.credit_balance ?? 0),
    totalOwed: Number(data?.total_owed ?? 0),
  }
}

export async function createCustomer(name: string, phone: string): Promise<Customer> {
  const res = await supabase.from('customers').insert({ name: name.trim(), phone: phone.trim() }).select().single()
  if (res.error?.code === '23505') throw new Error('A customer with that phone number already exists')
  return unwrap(res)
}

export interface NewOrder {
  customerType: CustomerType
  customerId: string | null
  serviceType: ServiceType
  weightKg: number
  /** Method of the payment made now. Ignored when nothing is paid now. */
  paymentMethod: PaymentMethod | null
  /** Paid now. Left out (undefined) means paid in full; 0 saves the order unpaid (BR18). */
  amountPaid?: number
  /** QR reference number, if any (BR19). */
  paymentReference?: string
  /** The shop QR code the customer scanned (admin > Payment QR). */
  qrAccountId?: string | null
  addonIds: string[]
  /** Washer to reserve. Required for self-service, optional for full-service. */
  machineId: string | null
}

/** Creates the order server-side (totals recomputed there) and returns the joined detail for the receipt. */
export async function createOrder(order: NewOrder): Promise<OrderDetail> {
  const created = unwrap(
    await supabase.rpc('create_order', {
      payload: {
        customer_type: order.customerType,
        customer_id: order.customerId,
        service_type: order.serviceType,
        weight_kg: order.weightKg,
        payment_method: order.paymentMethod,
        amount_paid: order.amountPaid,
        payment_reference: order.paymentReference,
        qr_account_id: order.paymentMethod === 'qr' ? (order.qrAccountId ?? null) : null,
        addon_ids: order.addonIds,
        machine_id: order.machineId,
      },
    }),
  )
  const detail = unwrap(await supabase.from('order_details').select('*').eq('id', created.id).single())
  return mapOrderDetail(detail)
}
