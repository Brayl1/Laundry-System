import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchBranding } from './api'
import { applyBrandColor, cacheBranding, readCachedBranding, type Branding } from './branding'
import { BrandingContext } from './context'

export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setState] = useState<Branding>(readCachedBranding)
  const [preview, setPreview] = useState<string | null>(null)

  const setBranding = useCallback((b: Branding) => {
    setState(b)
    cacheBranding(b)
  }, [])

  useEffect(() => {
    fetchBranding()
      .then(setBranding)
      .catch(() => {
        // Offline, or the branding migration is not applied yet: keep the cached or default branding.
      })
  }, [setBranding])

  useEffect(() => {
    applyBrandColor(preview ?? branding.color)
  }, [preview, branding.color])

  // Browser tab icon follows the logo.
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) return
    link.type = 'image/png'
    if (branding.logoUrl) link.href = branding.logoUrl
    else {
      link.type = 'image/svg+xml'
      link.href = '/favicon.svg'
    }
  }, [branding.logoUrl])

  // Layout effect: runs before pages that set their own title (like the admin panel), so theirs wins.
  useLayoutEffect(() => {
    document.title = branding.appName
  }, [branding.appName])

  const value = useMemo(() => ({ ...branding, setBranding, previewColor: setPreview }), [branding, setBranding])
  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>
}
