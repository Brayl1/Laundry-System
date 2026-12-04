import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { initials, orderStatusLabel } from '@/lib/format'
import { statusStyle } from '@/lib/statusStyle'
import type { OrderStatus } from '@/lib/types'
import { cn } from '../cn'
import { MachinePorthole } from './MachinePorthole'

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('size-5 animate-spin text-slate-500', className)} aria-label="Loading" />
}

/** The shop's own washing machine, running, while a page loads. */
export function PageLoader() {
  return (
    <div role="status" className="flex min-h-60 flex-col items-center justify-center gap-3">
      <MachinePorthole status="in_use" label="Loading" className="size-20" />
      <p className="text-xs text-slate-500">Loading…</p>
    </div>
  )
}

interface PageHeaderProps {
  title: string
  subtitle?: string
  backTo?: string
  actions?: ReactNode
}

export function PageHeader({ title, subtitle, backTo, actions }: PageHeaderProps) {
  return (
    <div className="mb-6">
      {backTo && (
        <Link
          to={backTo}
          className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-950"
        >
          <ArrowLeft className="size-4" /> Back to Dashboard
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-medium text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
        </div>
        {actions}
      </div>
    </div>
  )
}

const badgeTones = {
  yellow: 'bg-amber-100 text-amber-800',
  blue: 'bg-blue-100 text-blue-800',
  green: 'bg-green-100 text-green-800',
  slate: 'bg-slate-100 text-slate-700',
  red: 'bg-red-100 text-red-700',
} as const

export type BadgeTone = keyof typeof badgeTones

export function Badge({ tone = 'slate', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium', badgeTones[tone])}>
      {children}
    </span>
  )
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <motion.p
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
    >
      {message}
    </motion.p>
  )
}

/** Fades and lifts children in, staggered by index. */
export function FadeIn({ index = 0, children, className }: { index?: number; children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06, duration: 0.3, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  )
}

/** An order status in its colour from lib/statusStyle, with its name from Table 3 (Received, Ready, …). */
export function StatusBadge({ status }: { status: OrderStatus }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium', statusStyle[status].badge)}>
      <span className={cn('size-1.5 rounded-full', statusStyle[status].dot)} aria-hidden />
      {orderStatusLabel[status]}
    </span>
  )
}

// Soft backgrounds with dark text, all 7:1 or more. The same customer always gets the same colour.
const avatarTones = [
  'bg-amber-100 text-amber-800',
  'bg-blue-100 text-blue-800',
  'bg-green-100 text-green-800',
  'bg-violet-100 text-violet-800',
  'bg-rose-100 text-rose-800',
  'bg-teal-100 text-teal-800',
]

function toneFor(key: string): string {
  let hash = 0
  for (const ch of key) hash = (hash * 31 + ch.charCodeAt(0)) | 0
  return avatarTones[Math.abs(hash) % avatarTones.length]
}

/** Initials badge, name and phone, so a regular customer is easy to spot in a list. Walk-ins show a plain label. */
export function CustomerCell({ name, phone, fallback }: { name: string | null; phone: string | null; fallback: string }) {
  if (!name) {
    return (
      <span className="flex items-center gap-2.5">
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-medium text-slate-600" aria-hidden>
          –
        </span>
        <span className="text-slate-600">{fallback}</span>
      </span>
    )
  }
  return (
    <span className="flex items-center gap-2.5">
      <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold', toneFor(phone ?? name))} aria-hidden>
        {initials(name)}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium text-slate-900">{name}</span>
        {phone && <span className="block font-mono text-xs text-slate-500">{phone}</span>}
      </span>
    </span>
  )
}
