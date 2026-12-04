import { motion } from 'motion/react'
import { Archive, ChevronRight, GripVertical, StickyNote, WashingMachine, Wallet } from 'lucide-react'
import type { OrderDetail, OrderStatus } from '@/lib/types'
import { customerTypeLabel, peso, serviceTypeLabel, timeAgo } from '@/lib/format'
import { orderBalance, shelfParts } from '@/lib/orderDetail'
import { statusStyle } from '@/lib/statusStyle'
import { Button, type ButtonProps } from '@/shared/ui'
import { cn } from '@/shared/cn'

type Stage = Exclude<OrderStatus, 'claimed'>

/** What the single button on a ticket does at each stage. */
const nextStep: Record<Stage, { to: OrderStatus; label: string; variant: NonNullable<ButtonProps['variant']> }> = {
  pending: { to: 'washing', label: 'Start washing', variant: 'blue' },
  washing: { to: 'drying', label: 'Move to drying', variant: 'blue' },
  drying: { to: 'done', label: 'Mark ready', variant: 'success' },
  done: { to: 'claimed', label: 'Handed over', variant: 'primary' },
}


interface OrderTicketProps {
  order: OrderDetail & { status: Stage }
  now: number
  onAdvance: (id: string, status: OrderStatus) => void
  /** Pending orders are started through an approval dialog instead of a plain status change. */
  onStart: (order: OrderDetail) => void
  /** Washing orders move to drying through the dryer dialog. */
  onDry: (order: OrderDetail) => void
  /** Opens the payment dialog (storage charge or any unpaid balance). */
  onPay: (order: OrderDetail) => void
  onShelf: (order: OrderDetail) => void
  /** Opens the order detail panel (storage, note, payments, progress). */
  onOpen: (order: OrderDetail) => void
  /** Drag and drop. The buttons stay as the fallback for touch screens and keyboards. */
  isDragging: boolean
  onDragStart: (id: string) => void
  onDragEnd: () => void
}

export const DRAG_MIME = 'application/x-laundry-order'

export function OrderTicket({ order: o, now, onAdvance, onStart, onDry, onPay, onShelf, onOpen, isDragging, onDragStart, onDragEnd }: OrderTicketProps) {
  const step = nextStep[o.status]
  const balance = orderBalance(o)
  const shelf = shelfParts(o)
  return (
    <motion.li
      layout
      layoutId={`ticket-${o.id}`}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: isDragging ? 0.45 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      className={cn('rounded-lg border border-l-4 border-slate-200 bg-white shadow-sm', statusStyle[o.status].stripe)}
    >
      {/* A plain div carries the HTML5 drag events: motion's own onDrag props mean something else. */}
      <div
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_MIME, o.id)
          e.dataTransfer.setData('text/plain', o.code)
          e.dataTransfer.effectAllowed = 'move'
          onDragStart(o.id)
        }}
        onDragEnd={onDragEnd}
        className="cursor-grab p-3 active:cursor-grabbing"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="flex min-w-0 items-center gap-1 font-medium text-slate-900">
            <GripVertical className="-ml-1 size-4 shrink-0 text-slate-500" aria-hidden />
            <span className="truncate">{o.customerName ?? customerTypeLabel[o.customerType]}</span>
          </p>
          <button
            type="button"
            onClick={() => onOpen(o)}
            className="-my-1 -mr-1 shrink-0 rounded-md px-1.5 py-1 font-mono text-sm text-slate-500 hover:bg-slate-100 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-500"
            aria-label={`Open details of ${o.code}`}
            title="Open order details"
          >
            #{o.code.slice(-4)}
          </button>
        </div>

        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>{serviceTypeLabel[o.serviceType]}</span>
          <span>{o.weightKg} kg</span>
          {o.machineLabel ? (
            <span className="inline-flex items-center gap-1">
              <WashingMachine className="size-3.5" aria-hidden /> {o.status === 'pending' ? `Reserved ${o.machineLabel}` : o.machineLabel}
            </span>
          ) : (
            o.status === 'pending' && <span className="text-amber-700">No washer yet</span>
          )}
        </p>

        <div className="mt-2 flex items-baseline justify-between text-sm">
          <span className="font-medium tabular-nums text-slate-900">{peso(o.total)}</span>
          <span className="text-xs text-slate-500">{timeAgo(o.createdAt, now)}</span>
        </div>

        {o.storageCharge > 0 && (
          <p className="mt-2 inline-flex items-center rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Storage charge {peso(o.storageCharge)}</p>
        )}

        {(shelf.place || shelf.note) && (
          // Opens the order panel, where the full note is shown. The note is often longer than the card.
          <button
            type="button"
            onClick={() => onOpen(o)}
            className="group mt-2 flex w-full items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-2 text-left transition-colors hover:border-blue-200 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-500"
            aria-label={`Storage for ${o.code}: ${shelf.place ?? 'no bin'}${shelf.note ? `, note: ${shelf.note}` : ''}. Open details`}
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-blue-800">
                <Archive className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{shelf.place ?? 'Note only'}</span>
              </span>
              {shelf.note && (
                <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-700">
                  <StickyNote className="size-3.5 shrink-0 text-amber-700" aria-hidden />
                  <span className="truncate">{shelf.note}</span>
                </span>
              )}
            </span>
            <ChevronRight className="size-4 shrink-0 text-blue-700 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </button>
        )}

        {balance > 0 && (
          <Button className="mt-3" variant="outline" fullWidth icon={<Wallet className="size-3.5" />} onClick={() => onPay(o)}>
            Collect {peso(balance)}
          </Button>
        )}

        {/* Stacked, not side by side: the board columns are narrow, and two full-size buttons do not fit in one row. */}
        <div className="mt-3 grid grid-cols-1 gap-2">
          <Button fullWidth variant={step.variant} onClick={() => (o.status === 'pending' ? onStart(o) : o.status === 'washing' ? onDry(o) : onAdvance(o.id, step.to))}>
            {step.label}
          </Button>
          {o.status === 'done' && (
            <Button fullWidth variant="outline" icon={<Archive className="size-3.5" />} onClick={() => onShelf(o)}>
              {o.shelfLocation ? 'Move shelf' : 'Put on shelf'}
            </Button>
          )}
        </div>
      </div>
    </motion.li>
  )
}
