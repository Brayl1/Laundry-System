import { supabase, unwrap } from '@/lib/supabase'
import { db } from '@/lib/untyped'
import { mapOrderDetail } from '@/lib/orderDetail'
import type { OrderDetail } from '@/lib/types'
import { buildReport, type RawReport, type Report } from './stats'

/**
 * Every number on the Reports page in one call. The database adds everything up with sum and group by
 * (report_summary), so no order rows come to the browser (issue #13).
 */
export async function fetchReport(start: Date | null): Promise<Report> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Manila'
  const { data, error } = await db.rpc('report_summary', { p_start: start?.toISOString() ?? null, p_tz: tz })
  if (error) throw new Error(error.message)
  return buildReport(data as RawReport, start)
}

/** Rows for the CSV download only, fetched when the button is pressed. */
export async function fetchOrdersForExport(start: Date | null): Promise<OrderDetail[]> {
  let query = supabase.from('order_details').select('*').order('created_at', { ascending: true })
  if (start) query = query.gte('created_at', start.toISOString())
  return unwrap(await query).map(mapOrderDetail)
}
