import { supabase } from '@/lib/supabase'
import { db } from '@/lib/untyped'

/** A shop QR code that customers scan to pay (GCash, Maya, a bank). Set up by the admin under Payment QR. */
export interface QrAccount {
  id: string
  name: string
  imagePath: string
  imageUrl: string
  active: boolean
  sort: number
}

const BUCKET = 'payment-qr'
const MAX_BYTES = 2 * 1024 * 1024
const TYPES = ['image/png', 'image/jpeg', 'image/webp']

interface Row {
  id: string
  name: string
  image_path: string
  active: boolean
  sort: number
}

const toAccount = (r: Row): QrAccount => ({
  id: r.id,
  name: r.name,
  imagePath: r.image_path,
  imageUrl: supabase.storage.from(BUCKET).getPublicUrl(r.image_path).data.publicUrl,
  active: r.active,
  sort: r.sort,
})

async function list(activeOnly: boolean): Promise<QrAccount[]> {
  let q = db.from('qr_accounts').select('id, name, image_path, active, sort').is('deleted_at', null)
  if (activeOnly) q = q.eq('active', true)
  const { data, error } = await q.order('sort').order('created_at')
  if (error) throw new Error(error.message)
  return (data as Row[]).map(toAccount)
}

/** Every QR code, for the admin page (turned-off ones included). */
export const fetchQrAccounts = () => list(false)

/** The QR codes a cashier can take payment with. */
export const fetchActiveQrAccounts = () => list(true)

/** Checks a picture before upload, so the admin gets a plain message instead of a storage error. */
export function checkQrImage(file: File): string | null {
  if (!TYPES.includes(file.type)) return 'Use a PNG, JPG or WebP picture of the QR code.'
  if (file.size > MAX_BYTES) return 'The picture is larger than 2 MB. Crop it to the QR code or save it smaller.'
  return null
}

async function upload(file: File): Promise<string> {
  const problem = checkQrImage(file)
  if (problem) throw new Error(problem)
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
  // A new name for every picture, so a replaced QR never shows the old picture from a cache.
  const path = `${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw new Error(error.message)
  return path
}

async function removeImage(path: string) {
  // Best effort: a leftover picture does no harm, and the QR change itself has already been saved.
  await supabase.storage.from(BUCKET).remove([path])
}

function nameError(message: string): Error {
  return /qr_accounts_name_key|duplicate key/i.test(message) ? new Error('There is already a QR code with that name.') : new Error(message)
}

export async function createQrAccount(name: string, file: File, sort: number): Promise<void> {
  const path = await upload(file)
  const { error } = await db.from('qr_accounts').insert({ name: name.trim(), image_path: path, sort }).select('id').single()
  if (error) {
    await removeImage(path)
    throw nameError(error.message)
  }
}

/** Rename a QR code, replace its picture, or turn it on or off. */
export async function updateQrAccount(account: QrAccount, patch: { name?: string; file?: File | null; active?: boolean }): Promise<void> {
  const row: Partial<Row> & { updated_at: string } = { updated_at: new Date().toISOString() }
  if (patch.name !== undefined) row.name = patch.name.trim()
  if (patch.active !== undefined) row.active = patch.active
  const newPath = patch.file ? await upload(patch.file) : null
  if (newPath) row.image_path = newPath

  const { error } = await db.from('qr_accounts').update(row).eq('id', account.id).select('id').single()
  if (error) {
    if (newPath) await removeImage(newPath)
    throw nameError(error.message)
  }
  if (newPath) await removeImage(account.imagePath)
}

/**
 * Removes a QR code from the till. The row is kept (soft delete) so old payments still show which code they went to,
 * and the picture is kept too so those payments can still show it.
 */
export async function deleteQrAccount(id: string): Promise<void> {
  const { error } = await db.from('qr_accounts').delete().eq('id', id)
  if (error) throw new Error(error.message)
}
