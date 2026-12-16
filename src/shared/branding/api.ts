import { db } from '@/lib/untyped'
import { DEFAULT_BRANDING, HEX_COLOR, type Branding } from './branding'

/** Public: works before sign-in, for the login and tracking pages. */
export async function fetchBranding(): Promise<Branding> {
  const { data, error } = await db.rpc('get_branding')
  if (error) throw new Error(error.message)
  const row = (data as { app_name: string; app_tagline: string; brand_color: string }[] | null)?.[0]
  if (!row) return DEFAULT_BRANDING
  return {
    appName: row.app_name?.trim() || DEFAULT_BRANDING.appName,
    tagline: row.app_tagline?.trim() ?? DEFAULT_BRANDING.tagline,
    color: HEX_COLOR.test(row.brand_color) ? row.brand_color : DEFAULT_BRANDING.color,
  }
}
