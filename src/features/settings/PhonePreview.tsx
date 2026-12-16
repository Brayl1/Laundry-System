import { useEffect, useRef, useState } from 'react'
import { RotateCw, Smartphone } from 'lucide-react'
import { applyBrandColor } from '@/shared/branding/branding'
import { cn } from '@/shared/cn'
import { Card } from '@/shared/ui'

const PAGES = [
  { path: '/', label: 'Cashier' },
  { path: '/transaction', label: 'New order' },
  { path: '/admin', label: 'Admin' },
] as const

/** The real app in a phone-sized frame. A color being chosen shows in it before saving. */
export function PhonePreview({ color, version }: { color: string; version: number }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [path, setPath] = useState<string>(PAGES[0].path)
  const [reloads, setReloads] = useState(0)

  const paint = () => {
    const root = frame.current?.contentDocument?.documentElement
    if (root) applyBrandColor(color, root)
  }

  useEffect(paint)

  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          <Smartphone className="size-4" aria-hidden /> Phone preview
        </span>
      }
      actions={
        <button
          type="button"
          onClick={() => setReloads((n) => n + 1)}
          className="inline-flex size-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          aria-label="Reload preview"
        >
          <RotateCw className="size-4" />
        </button>
      }
    >
      <div className="mb-4 inline-flex rounded-lg bg-slate-100 p-1" role="tablist" aria-label="Page to preview">
        {PAGES.map((p) => (
          <button
            key={p.path}
            type="button"
            role="tab"
            aria-selected={path === p.path}
            onClick={() => setPath(p.path)}
            className={cn('rounded-md px-3 py-1.5 text-xs font-medium', path === p.path ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="flex justify-center">
        <div className="rounded-[2.5rem] border-[10px] border-slate-900 bg-slate-900 shadow-xl">
          <div className="relative h-[640px] w-[320px] overflow-hidden rounded-[1.75rem] bg-white">
            <iframe
              key={`${path}-${version}-${reloads}`}
              ref={frame}
              src={path}
              title="Phone preview"
              onLoad={paint}
              className="absolute top-0 left-0 h-[740px] w-[370px] origin-top-left scale-[0.865] border-0"
            />
          </div>
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-slate-500">This is the live app at phone size. Name and logo changes show after saving.</p>
    </Card>
  )
}
