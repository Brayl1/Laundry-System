import type { OrderStatus } from './types'

/**
 * One colour per order status, used everywhere a status is shown: badges, the status dropdown, the board's
 * column dots and card stripes, the order detail panel and the progress steps. Change a status colour here only.
 * Text colours are the 800 shades on the 100 backgrounds, which are 7:1 or more (WCAG 1.4.3).
 */
export interface StatusStyle {
  /** Small dot or progress marker. */
  dot: string
  /** Left stripe on a board card. */
  stripe: string
  /** Badge: soft background with dark text. */
  badge: string
  /** Same colours as hex, for animated backgrounds. */
  hex: { bg: string; fg: string }
}

export const statusStyle: Record<OrderStatus, StatusStyle> = {
  pending: { dot: 'bg-amber-500', stripe: 'border-l-amber-500', badge: 'bg-amber-100 text-amber-800', hex: { bg: '#fef3c6', fg: '#973c00' } },
  washing: { dot: 'bg-blue-500', stripe: 'border-l-blue-500', badge: 'bg-blue-100 text-blue-800', hex: { bg: '#dbeafe', fg: '#193cb8' } },
  drying: { dot: 'bg-violet-500', stripe: 'border-l-violet-500', badge: 'bg-violet-100 text-violet-800', hex: { bg: '#ede9fe', fg: '#5d0ec0' } },
  done: { dot: 'bg-green-500', stripe: 'border-l-green-500', badge: 'bg-green-100 text-green-800', hex: { bg: '#dcfce7', fg: '#016630' } },
  claimed: { dot: 'bg-slate-500', stripe: 'border-l-slate-500', badge: 'bg-slate-100 text-slate-700', hex: { bg: '#f1f5f9', fg: '#314158' } },
}
