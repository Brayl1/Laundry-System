import { supabase } from '@/lib/supabase'
import { db } from '@/lib/untyped'
import { DEFAULT_BRANDING, HEX_COLOR, type Branding } from './branding'

const BUCKET = 'branding'
const MAX_LOGO_BYTES = 1024 * 1024
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

export const logoUrl = (path: string | null) =>
  path ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null

/** The path inside the bucket, read back from a public logo URL. */
export function logoPathFromUrl(url: string | null): string | null {
  if (!url) return null
  const marker = `/object/public/${BUCKET}/`
  const i = url.indexOf(marker)
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length))
}

/** Public: works before sign-in, for the login and tracking pages. */
export async function fetchBranding(): Promise<Branding> {
  const { data, error } = await db.rpc('get_branding')
  if (error) throw new Error(error.message)
  const row = (data as { app_name: string; app_tagline: string; brand_color: string; logo_path?: string | null }[] | null)?.[0]
  if (!row) return DEFAULT_BRANDING
  return {
    appName: row.app_name?.trim() || DEFAULT_BRANDING.appName,
    tagline: row.app_tagline?.trim() ?? DEFAULT_BRANDING.tagline,
    color: HEX_COLOR.test(row.brand_color) ? row.brand_color : DEFAULT_BRANDING.color,
    logoUrl: logoUrl(row.logo_path ?? null),
  }
}

/** Checks the file really is a PNG (by its first bytes, not just its name) and is small enough. */
export async function checkLogo(file: File): Promise<string | null> {
  if (file.size > MAX_LOGO_BYTES) return 'The logo is larger than 1 MB. Save it smaller and try again.'
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  const isPng = file.type === 'image/png' && PNG_SIGNATURE.every((b, i) => head[i] === b)
  return isPng ? null : 'Only PNG logos are allowed.'
}

/** Uploads under a new name each time, so a replaced logo never shows the old one from a cache. */
export async function uploadLogo(file: File): Promise<string> {
  const problem = await checkLogo(file)
  if (problem) throw new Error(problem)
  const path = `logo-${crypto.randomUUID()}.png`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: 'image/png', upsert: false })
  if (error) throw new Error(error.message)
  return path
}

/** Best effort: a leftover file does no harm once the settings point elsewhere. */
export async function removeLogo(path: string) {
  await supabase.storage.from(BUCKET).remove([path])
}
