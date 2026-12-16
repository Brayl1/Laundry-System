import { supabase, unwrap } from '@/lib/supabase'
import { db } from '@/lib/untyped'
import { localDateKey } from '@/lib/format'
import type { Machine } from '@/lib/types'
import type { Supply } from './alerts'

interface SupplyRow {
  id: string
  name: string
  unit: string
  stock: number | string
  low_threshold: number | string
  usage_per_kg: number | string
}

const toSupply = (r: SupplyRow): Supply => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  stock: Number(r.stock),
  lowThreshold: Number(r.low_threshold),
  usagePerKg: Number(r.usage_per_kg),
})

export async function fetchSupplies(): Promise<Supply[]> {
  return (unwrap(await db.from('supplies').select('*').is('deleted_at', null).order('name')) as SupplyRow[]).map(toSupply)
}

export interface InventoryData {
  supplies: Supply[]
  machines: Machine[]
}

export async function fetchInventory(): Promise<InventoryData> {
  const [supplies, machines] = await Promise.all([fetchSupplies(), supabase.from('machines').select('*').is('deleted_at', null).order('label')])
  return { supplies, machines: unwrap(machines) }
}

export interface SupplyInput {
  name: string
  unit: string
  stock: number
  lowThreshold: number
  usagePerKg: number
}

/** A new supply starts at 0; the opening stock is saved as a RESTOCK movement, like any delivery (BR25). */
export async function createSupply(s: SupplyInput): Promise<void> {
  const { data, error } = await db
    .from('supplies')
    .insert({
      name: s.name.trim(),
      unit: s.unit.trim() || 'ml',
      low_threshold: s.lowThreshold,
      usage_per_kg: s.usagePerKg,
    })
    .select('id')
    .single()
  if (error?.code === '23505') throw new Error('A supply with that name already exists')
  if (error) throw new Error(error.message)
  if (s.stock > 0) await restockSupply((data as { id: string }).id, s.stock)
}

/** Saves a delivery as a RESTOCK movement. A trigger adds it to the stock on hand, so the stock always equals the sum of its movements. */
export async function restockSupply(id: string, amount: number): Promise<void> {
  const { error } = await db.from('stock_movements').insert({ supply_id: id, movement_type: 'restock', quantity: amount })
  if (error) throw new Error(error.message)
}

export async function updateSupplyRules(id: string, patch: { lowThreshold?: number; usagePerKg?: number }): Promise<void> {
  const { error } = await db
    .from('supplies')
    .update({
      ...(patch.lowThreshold !== undefined && { low_threshold: patch.lowThreshold }),
      ...(patch.usagePerKg !== undefined && { usage_per_kg: patch.usagePerKg }),
    })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

/** Rename a supply or change its unit, alert level and per-kilo use. Stock changes only through restocks. */
export async function updateSupply(id: string, s: Omit<SupplyInput, 'stock'>): Promise<void> {
  const { error } = await db
    .from('supplies')
    .update({ name: s.name.trim(), unit: s.unit.trim() || 'ml', low_threshold: s.lowThreshold, usage_per_kg: s.usagePerKg })
    .eq('id', id)
    .select('id')
    .single()
  if (error?.code === '23505') throw new Error('A supply with that name already exists')
  if (error) throw new Error(error.message)
}

/** Soft delete: the supply is hidden and no longer deducted, but its movements and history stay (issue #16). */
export async function deleteSupply(id: string): Promise<void> {
  const { error } = await db.from('supplies').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

/** The technician came: start counting loads again. */
export async function markServiced(machineId: string): Promise<void> {
  unwrap(await supabase.from('machines').update({ loads_since_service: 0, last_serviced_date: localDateKey(new Date()) }).eq('id', machineId).select('id').single())
}

export async function setServiceInterval(machineId: string, loads: number): Promise<void> {
  unwrap(await supabase.from('machines').update({ service_every: loads }).eq('id', machineId).select('id').single())
}
