import type { Database } from './database.types'

type Enums = Database['public']['Enums']

export type CustomerType = Enums['customer_type']
export type ServiceType = Enums['service_type']
export type PaymentMethod = Enums['payment_method']
export type OrderStatus = Enums['order_status']
export type MachineStatus = Enums['machine_status']
export type UserRole = Enums['user_role']

export type Settings = Database['public']['Tables']['settings']['Row']
export type Addon = Database['public']['Tables']['addons']['Row']
export type Machine = Database['public']['Tables']['machines']['Row']
export type Customer = Database['public']['Tables']['customers']['Row']
export type Profile = Database['public']['Tables']['profiles']['Row']

export interface OrderLine {
  name: string
  price: number
}

/** A fully joined order, as shown in tables and on receipts. */
export interface OrderDetail {
  id: string
  code: string
  createdAt: string
  customerType: CustomerType
  customerName: string | null
  customerPhone: string | null
  serviceType: ServiceType
  weightKg: number
  pricePerKg: number
  subtotal: number
  total: number
  /** Method used at the counter; null when the order was saved unpaid (BR18). */
  paymentMethod: PaymentMethod | null
  status: OrderStatus
  machineLabel: string | null
  /** Where the finished bag is stored as one readable line, e.g. "Shelf 2, Bin B · blue bag". Built by the database. */
  shelfLocation: string | null
  /** The bin the bag is in (a row of shelf_bins), or null. */
  shelfBinId: string | null
  /** The free-text note kept with the bag, e.g. "blue bag". */
  shelfNote: string | null
  /** Storage charge so far: calculated while Ready, the saved final amount once Claimed. */
  storageCharge: number
  /** Everything paid so far on this order (the sum of its payments). */
  amountPaid: number
  /** Still owed: price + storage charge - payments, never below zero (BR20). */
  balance: number
  cashierName: string
  addons: OrderLine[]
}

export const ORDER_STATUSES: OrderStatus[] = ['pending', 'washing', 'drying', 'done', 'claimed']
