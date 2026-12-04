import { AnimatePresence, motion } from 'motion/react'
import { Printer } from 'lucide-react'
import type { OrderDetail, OrderStatus } from '@/lib/types'
import { customerTypeLabel, formatDateTime, paidStatusLabel, paymentLabel, peso, serviceTypeLabel } from '@/lib/format'
import { Button, CustomerCell } from '@/shared/ui'
import { StatusSelect } from './StatusSelect'

const columns = ['Order ID', 'Date/Time', 'Customer', 'Service', 'Weight', 'Payment', 'Amount', 'Machine', 'Cashier', 'Status', 'Actions']

interface OrdersTableProps {
  orders: OrderDetail[]
  onStatusChange: (id: string, status: OrderStatus) => void
  onPrint: (order: OrderDetail) => void
  onPay: (order: OrderDetail) => void
  /** Opens the order detail panel. */
  onOpen: (order: OrderDetail) => void
}

export function OrdersTable({ orders, onStatusChange, onPrint, onPay, onOpen }: OrdersTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
      <table className="w-full min-w-[64rem] text-left text-sm">
        <thead className="border-b border-slate-200 text-xs font-medium text-slate-600">
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col" className="px-4 py-3 font-medium">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {orders.map((o) => (
              <motion.tr
                key={o.id}
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="border-b border-slate-100 last:border-0 hover:bg-slate-50"
              >
                <td className="px-4 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onOpen(o)}
                    className="min-h-9 rounded-md font-mono text-xs font-medium text-blue-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-blue-500"
                    aria-label={`Open details of ${o.code}`}
                  >
                    {o.code}
                  </button>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(o.createdAt)}</td>
                <td className="px-4 py-3">
                  <CustomerCell name={o.customerName} phone={o.customerPhone} fallback={customerTypeLabel[o.customerType]} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{serviceTypeLabel[o.serviceType]}</td>
                <td className="px-4 py-3 whitespace-nowrap">{o.weightKg} kg</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  {paymentLabel(o.paymentMethod)}
                  {o.balance > 0 && <p className="text-xs font-medium text-red-700">{paidStatusLabel(o)}, owes {peso(o.balance)}</p>}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">{peso(o.total)}</td>
                <td className="px-4 py-3 whitespace-nowrap">{o.machineLabel ?? '–'}</td>
                <td className="px-4 py-3">{o.cashierName}</td>
                <td className="px-4 py-3">
                  <StatusSelect value={o.status} orderCode={o.code} onChange={(s) => onStatusChange(o.id, s)} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" icon={<Printer className="size-3.5" />} onClick={() => onPrint(o)}>
                      Print
                    </Button>
                    {o.balance > 0 && (
                      <Button variant="success" size="sm" onClick={() => onPay(o)}>
                        Add payment
                      </Button>
                    )}
                  </div>
                </td>
              </motion.tr>
            ))}
          </AnimatePresence>
        </tbody>
      </table>
    </div>
  )
}
