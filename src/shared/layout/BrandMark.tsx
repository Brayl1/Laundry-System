import { Droplet } from 'lucide-react'
import { useBranding } from '../branding'
import { cn } from '../cn'

interface BrandMarkProps {
  size?: 'md' | 'lg'
  /** `blue` is the cashier POS, `dark` is the admin panel. */
  tone?: 'blue' | 'dark'
  /** Show this logo instead of the saved one (the Branding page preview). `null` forces the default icon. */
  logoUrl?: string | null
}

export function BrandMark({ size = 'md', tone = 'blue', logoUrl }: BrandMarkProps) {
  const branding = useBranding()
  const logo = logoUrl === undefined ? branding.logoUrl : logoUrl
  const box = size === 'lg' ? 'size-14' : 'size-9'

  if (logo) {
    return (
      <span className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200', box)}>
        <img src={logo} alt="" className="size-full object-contain" />
      </span>
    )
  }

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl text-white shadow-sm',
        tone === 'blue' ? 'bg-blue-600' : 'bg-slate-900 ring-1 ring-white/20',
        size === 'lg' ? 'size-14 [&_svg]:size-7' : 'size-9 [&_svg]:size-5',
      )}
    >
      <Droplet />
    </span>
  )
}
