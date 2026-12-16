import { Link } from 'react-router-dom'
import { LogOut, ShieldCheck } from 'lucide-react'
import { useBranding } from '../branding'
import { useClock } from '../hooks/useClock'
import { Button, PaletteButton } from '../ui'
import { BrandMark } from './BrandMark'

interface HeaderProps {
  userName: string
  /** Admins get a shortcut to the admin panel. */
  isAdmin?: boolean
  onLogout: () => void
}

export function Header({ userName, isAdmin, onLogout }: HeaderProps) {
  const now = useClock()
  const { appName } = useBranding()
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur print:hidden">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" className="flex min-w-0 items-center gap-3">
          <BrandMark />
          <div className="min-w-0 leading-tight">
            <p className="truncate font-medium text-slate-900">{appName}</p>
            <p className="truncate text-xs text-slate-500">Welcome, {userName}</p>
          </div>
        </Link>
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <div className="hidden md:block">
            <PaletteButton />
          </div>
          <div className="hidden text-right leading-tight lg:block">
            <p className="text-sm tabular-nums text-slate-900">{now.toLocaleTimeString('en-US')}</p>
            <p className="text-xs text-slate-500">
              {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
            </p>
          </div>
          {isAdmin && (
            <Link
              to="/admin"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 text-xs font-medium whitespace-nowrap text-white hover:bg-slate-700 sm:px-3"
              aria-label="Admin Panel"
            >
              <ShieldCheck className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Admin Panel</span>
            </Link>
          )}
          <Button variant="outline" size="sm" icon={<LogOut className="size-3.5" />} onClick={onLogout} aria-label="Logout">
            <span className="hidden sm:inline">Logout</span>
          </Button>
        </div>
      </div>
    </header>
  )
}
