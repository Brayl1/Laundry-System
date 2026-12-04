// Sends one of the shop's SMS messages through Semaphore (https://semaphore.co), a Philippine SMS gateway.
//
// Deploy:   supabase functions deploy send-sms
// Secrets:  supabase secrets set SEMAPHORE_API_KEY=xxxx            (required)
//           supabase secrets set SEMAPHORE_SENDER_NAME=YourShop    (optional, must be approved by Semaphore)
//           supabase secrets set APP_URL=https://your-app.vercel.app (optional; for the tracking link)
//
// Issue #14. The browser can no longer choose the number or the text:
//   * only signed-in, active staff can call it
//   * it sends only the shop's own messages, built here from the database:
//       dropoff  - "we got your laundry" with the tracking link, for an existing order, to that order's customer
//       ready    - "ready for pickup", for an existing order, to that order's customer
//       reminder - a balance reminder, to a customer who owes the shop money on the credit ledger
//   * limits per staff account, per order, per customer and per day, counted from sms_log
//   * the log line is written here with the service role; the browser cannot write to sms_log
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase to every function.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const LIMITS = {
  perStaffPer10Min: 20,
  /** A drop-off text once per order, a ready text at most twice (one resend). */
  perOrder: { dropoff: 1, ready: 2 } as Record<string, number>,
  /** One balance reminder per customer per day. */
  remindersPerCustomerPerDay: 1,
  perDay: 300,
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** 09171234567, +63 917 123 4567 and 639171234567 all become 09171234567. Returns null if it is not a PH mobile number. */
function normalizeNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (/^09\d{9}$/.test(digits)) return digits
  if (/^639\d{9}$/.test(digits)) return `0${digits.slice(2)}`
  if (/^9\d{9}$/.test(digits)) return `0${digits}`
  return null
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

// Same templates as src/features/notifications/messages.ts. Plain ASCII so the SMS stays in the cheaper format.
const php = (n: number) => `PHP ${n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const templates = {
  dropoff: (shop: string, code: string, url: string) => `${shop}: we got your laundry (${code}). Track it here: ${url}`,
  ready: (shop: string, code: string, shelf: string | null) =>
    `${shop}: your laundry (${code}) is ready for pickup.${shelf ? ` It is kept at ${shelf}.` : ''} Thank you!`,
  reminder: (shop: string, name: string, balance: number, due: string | null) =>
    `Hi ${name}, this is ${shop}. You have an unpaid balance of ${php(balance)}${due ? ` due ${due}` : ''}. Thank you!`,
}

/** Where the tracking page lives: APP_URL if set, else the site that called the function. */
function appOrigin(req: Request): string | null {
  const configured = Deno.env.get('APP_URL')
  if (configured) return configured.replace(/\/$/, '')
  const origin = req.headers.get('Origin')
  return origin && /^https?:\/\//.test(origin) ? origin.replace(/\/$/, '') : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const supabase = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  })
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) return json({ error: 'Not signed in' }, 401)
  const { data: isStaff } = await supabase.rpc('is_staff')
  if (!isStaff) return json({ error: 'This account is deactivated' }, 403)
  const userId = userData.user.id

  // Only these fields are read. Any `to` or `message` in the request is ignored.
  let payload: { kind?: unknown; orderId?: unknown; customerId?: unknown }
  try {
    payload = await req.json()
  } catch {
    return json({ error: 'Invalid request body' }, 400)
  }
  const kind = typeof payload.kind === 'string' ? payload.kind : ''
  if (!['dropoff', 'ready', 'reminder'].includes(kind)) return json({ error: 'Unknown message kind' }, 400)

  const apikey = Deno.env.get('SEMAPHORE_API_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!apikey) return json({ error: 'SEMAPHORE_API_KEY is not set on the server' }, 500)
  if (!serviceKey) return json({ error: 'The function is not configured' }, 500)
  const admin = createClient(url, serviceKey)

  const { data: settings } = await admin.from('settings').select('shop_name').eq('id', 1).single()
  const shop = settings?.shop_name ?? 'Laundry Shop'

  let number: string | null = null
  let message = ''
  let orderId: string | null = null
  let customerId: string | null = null

  if (kind === 'dropoff' || kind === 'ready') {
    orderId = typeof payload.orderId === 'string' ? payload.orderId : null
    if (!orderId) return json({ error: 'Which order?' }, 400)
    const { data: order } = await admin
      .from('order_details')
      .select('id, code, customer_id, customer_phone, shelf_location, status')
      .eq('id', orderId)
      .maybeSingle()
    if (!order) return json({ error: 'Order not found' }, 404)
    if (!order.customer_id || !order.customer_phone) return json({ error: 'This order has no customer number' }, 400)
    if (kind === 'ready' && order.status !== 'done') return json({ error: 'The order is not ready yet' }, 409)
    number = normalizeNumber(order.customer_phone)
    customerId = order.customer_id
    if (kind === 'dropoff') {
      const origin = appOrigin(req)
      if (!origin) return json({ error: 'Set the APP_URL secret so the tracking link can be built' }, 500)
      message = templates.dropoff(shop, order.code, `${origin}/track/${encodeURIComponent(order.code)}`)
    } else {
      message = templates.ready(shop, order.code, order.shelf_location)
    }

    const { count: sentForOrder } = await admin
      .from('sms_log')
      .select('id', { count: 'exact', head: true })
      .eq('order_id', orderId)
      .eq('kind', kind)
    if ((sentForOrder ?? 0) >= LIMITS.perOrder[kind]) return json({ error: 'This text was already sent for this order' }, 429)
  } else {
    customerId = typeof payload.customerId === 'string' ? payload.customerId : null
    if (!customerId) return json({ error: 'Which customer?' }, 400)
    const { data: owed } = await admin
      .from('customer_balances')
      .select('name, phone, credit_balance, next_due')
      .eq('customer_id', customerId)
      .maybeSingle()
    if (!owed) return json({ error: 'Customer not found' }, 404)
    if (Number(owed.credit_balance) <= 0) return json({ error: 'This customer has no balance to remind about' }, 409)
    number = normalizeNumber(owed.phone)
    message = templates.reminder(shop, String(owed.name).split(' ')[0], Number(owed.credit_balance), owed.next_due)

    const { count: reminded } = await admin
      .from('sms_log')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('kind', 'reminder')
      .gte('created_at', minutesAgo(24 * 60))
    if ((reminded ?? 0) >= LIMITS.remindersPerCustomerPerDay) return json({ error: 'This customer was already reminded today' }, 429)
  }

  if (!number) return json({ error: "The customer's number is not a valid Philippine mobile number" }, 400)

  // Limits, counted from the log. Failed attempts count too, so a loop of failures cannot hammer the gateway.
  const { count: staffRecent } = await admin
    .from('sms_log')
    .select('id', { count: 'exact', head: true })
    .eq('sent_by', userId)
    .gte('created_at', minutesAgo(10))
  if ((staffRecent ?? 0) >= LIMITS.perStaffPer10Min) {
    return json({ error: 'Too many texts in a short time. Try again in a few minutes' }, 429)
  }
  const { count: today } = await admin
    .from('sms_log')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', minutesAgo(24 * 60))
  if ((today ?? 0) >= LIMITS.perDay) return json({ error: 'The daily text limit for the shop was reached' }, 429)

  const form = new URLSearchParams({ apikey, number, message })
  const sender = Deno.env.get('SEMAPHORE_SENDER_NAME')
  if (sender) form.set('sendername', sender)

  let error: string | null = null
  try {
    const res = await fetch('https://api.semaphore.co/api/v4/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    })
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 200)
      error = `Semaphore replied ${res.status}: ${detail}`
    }
  } catch (e) {
    error = e instanceof Error ? e.message : 'Could not reach the SMS gateway'
  }

  await admin.from('sms_log').insert({
    kind,
    recipient: number,
    message,
    status: error ? 'failed' : 'sent',
    error,
    order_id: orderId,
    customer_id: customerId,
    sent_by: userId,
  })

  return error ? json({ error }, 502) : json({ ok: true })
})
