export interface Branding {
  appName: string
  tagline: string
  /** Main color as #rrggbb. */
  color: string
  /** Public URL of the uploaded PNG logo; null shows the default droplet icon. */
  logoUrl: string | null
}

export const DEFAULT_BRANDING: Branding = {
  appName: 'Laundry System',
  tagline: 'Laundry shop management',
  color: '#2563eb',
  logoUrl: null,
}

export const HEX_COLOR = /^#[0-9a-f]{6}$/i

/** Ready-made colors for the picker. */
export const COLOR_PRESETS = ['#2563eb', '#0891b2', '#0d9488', '#16a34a', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#475569']

/**
 * The app is styled with Tailwind's `blue-*` shades. Re-pointing those theme variables
 * at shades of the chosen color recolors every button, link and highlight at once.
 */
const SHADES: [step: number, mix: string][] = [
  [50, 'white 94%'],
  [100, 'white 87%'],
  [200, 'white 75%'],
  [300, 'white 58%'],
  [400, 'white 32%'],
  [500, 'white 14%'],
  [600, ''],
  [700, 'black 16%'],
  [800, 'black 32%'],
  [900, 'black 46%'],
  [950, 'black 62%'],
]

export function applyBrandColor(color: string, root: HTMLElement = document.documentElement) {
  const base = HEX_COLOR.test(color) ? color : DEFAULT_BRANDING.color
  for (const [step, mix] of SHADES) {
    root.style.setProperty(`--color-blue-${step}`, mix ? `color-mix(in oklab, ${base}, ${mix})` : base)
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', base)
}

const CACHE_KEY = 'branding'

/** Last known branding, so the right name and color show before the server answers. */
export function readCachedBranding(): Branding {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (raw) return { ...DEFAULT_BRANDING, ...(JSON.parse(raw) as Partial<Branding>) }
  } catch {
    // Private mode or bad data: fall back to the defaults.
  }
  return DEFAULT_BRANDING
}

export function cacheBranding(b: Branding) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(b))
  } catch {
    // Storage full or blocked: the branding still applies for this visit.
  }
}
