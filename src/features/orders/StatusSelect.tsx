import { motion } from 'motion/react'
import { ChevronDown } from 'lucide-react'
import { ORDER_STATUSES, type OrderStatus } from '@/lib/types'
import { orderStatusLabel } from '@/lib/format'
import { statusStyle } from '@/lib/statusStyle'


interface StatusSelectProps {
  value: OrderStatus
  onChange: (status: OrderStatus) => void
  orderCode: string
}

export function StatusSelect({ value, onChange, orderCode }: StatusSelectProps) {
  return (
    <motion.div
      className="relative inline-flex items-center rounded-md"
      animate={{ backgroundColor: statusStyle[value].hex.bg, color: statusStyle[value].hex.fg }}
      transition={{ duration: 0.25 }}
    >
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as OrderStatus)}
        aria-label={`Status for ${orderCode}`}
        className="cursor-pointer appearance-none bg-transparent min-h-9 py-2 pr-7 pl-3 text-xs font-medium focus:outline-none"
      >
        {ORDER_STATUSES.map((s) => (
          <option key={s} value={s} className="bg-white text-slate-900">
            {orderStatusLabel[s]}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-1.5 size-3" aria-hidden />
    </motion.div>
  )
}
