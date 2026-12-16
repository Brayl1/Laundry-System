import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { Menu, X } from 'lucide-react'
import { useAuth } from '@/features/auth'
import { useBranding } from '@/shared/branding'
import { BrandMark } from '@/shared/layout/BrandMark'
import { CommandPalette, type PaletteCommand } from '@/shared/ui'
import { AdminSidebar } from './AdminSidebar'
import { navSections } from './nav'

/** Admin interface: fixed sidebar on desktop, slide-over drawer on mobile. Admin-only access is enforced by the route guard. */
export function AdminShell() {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const { appName } = useBranding()

  // Close the drawer after navigating.
  useEffect(() => {
    setDrawerOpen(false)
  }, [location.pathname])

  useEffect(() => {
    document.title = `Admin · ${appName}`
    return () => {
      document.title = appName
    }
  }, [appName])

  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  if (!profile) return null

  const commands: PaletteCommand[] = [
    ...navSections.flatMap((section) => section.items.map((item) => ({ id: item.to, label: item.label, group: section.label, icon: item.icon, to: item.to }))),
    { id: 'open-pos', label: 'Open POS', group: 'Counter', to: '/' },
    { id: 'logout', label: 'Log out', group: 'Account', run: signOut },
  ]

  return (
    <div className="min-h-screen lg:pl-64">
      <CommandPalette commands={commands} />
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block print:hidden">
        <AdminSidebar profile={profile} onLogout={signOut} />
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex size-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
        <Link to="/admin" className="flex min-w-0 items-center gap-2.5">
          <BrandMark tone="dark" />
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-medium text-slate-900">{appName}</span>
            <span className="block text-xs text-slate-500">Admin Panel</span>
          </span>
        </Link>
      </header>

      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden print:hidden">
            <motion.div
              className="absolute inset-0 bg-slate-900/50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              aria-hidden
            />
            <motion.aside
              className="absolute inset-y-0 left-0 w-64 max-w-[85vw]"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            >
              <AdminSidebar profile={profile} onLogout={signOut} />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="absolute top-4 -right-12 rounded-full bg-white p-2 text-slate-700 shadow-md"
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <motion.main
        key={location.pathname}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="mx-auto max-w-6xl px-4 py-8 sm:px-6"
      >
        <Outlet />
      </motion.main>
    </div>
  )
}
