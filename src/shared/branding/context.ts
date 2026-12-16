import { createContext, useContext } from 'react'
import { DEFAULT_BRANDING, type Branding } from './branding'

export interface BrandingContextValue extends Branding {
  /** Show new branding right away, e.g. after an admin saves it. */
  setBranding: (b: Branding) => void
  /** Try a color without saving it; pass null to go back to the saved one. */
  previewColor: (color: string | null) => void
}

export const BrandingContext = createContext<BrandingContextValue>({
  ...DEFAULT_BRANDING,
  setBranding: () => {},
  previewColor: () => {},
})

export const useBranding = () => useContext(BrandingContext)
