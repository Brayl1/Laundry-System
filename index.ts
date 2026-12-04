// Sends one SMS through Semaphore (https://semaphore.co), a Philippine SMS gateway.
//
// Deploy:   supabase functions deploy send-sms
// Secrets:  supabase secrets set SEMAPHORE_API_KEY=xxxx            (required)
//           supabase secrets set SEMAPHORE_SENDER_NAME=YourShop    (optional, must be approved by Semaphore)
//
// Only signed-in, active staff can call it, so the key never reaches the browser and the
// endpoint cannot be used by strangers to send texts on your account.
//
// Added for issue #14, on top of that:
//   * the number must belong to a customer of the shop, so the app cannot text strangers
//   * the kind is dropoff / ready / reminder
//   * limits per staff member, per number and per day, counted from sms_log
//   * the log line is written here with the service role; the browser can no longer write to sms_log
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase to every function.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const LIMITS = {
  perStaffPer10Min: 20,
  perNumberPerHour: 3,
  perDay: 300,
}
const KINDS = ['dropoff', 'ready', 'reminder']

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

  let payload: { to?: unknown; message?: unknown; kind?: unknown; orderId?: unknown }
  try {
    payload = await req.json()
  } catch {
    return json({ error: 'Invalid request body' }, 400)
  }
  const number = typeof payload.to === 'string' ? normalizeNumber(payload.to) : null
  const message = typeof payload.message === 'string' ? payload.message.trim() : ''
  const kind = typeof payload.kind === 'string' ? payload.kind : ''
  if (!number) return json({ error: 'That is not a valid Philippine mobile number' }, 400)
  if (!message || message.length > 480) return json({ error: 'Message must be 1 to 480 characters' }, 400)
  if (!KINDS.includes(kind)) return json({ error: 'Unknown message kind' }, 400)

  const apikey = Deno.env.get('SEMAPHORE_API_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!apikey) return json({ error: 'SEMAPHORE_API_KEY is not set on the server' }, 500)
  if (!serviceKey) return json({ error: 'The function is not configured' }, 500)
  const admin = createClient(url, serviceKey)

  // Only text customers of the shop. Customers store the number as typed, so compare normalised numbers.
  const { data: customers } = await admin.from('customers').select('id, phone')
  const customer = (customers ?? []).find((c: { phone: string }) => normalizeNumber(c.phone) === number)
  if (!customer) return json({ error: 'That number does not belong to a customer' }, 403)

  // Limits, counted from the log. Failed attempts count too, so a loop of failures cannot hammer the gateway.
  const { count: staffRecent } = await admin
    .from('sms_log')
    .select('id', { count: 'exact', head: true })
    .eq('sent_by', userId)
    .gte('created_at', minutesAgo(10))
  if ((staffRecent ?? 0) >= LIMITS.perStaffPer10Min) {
    return json({ error: 'Too many texts in a short time. Try again in a few minutes' }, 429)
  }
  const { count: numberRecent } = await admin
    .from('sms_log')
    .select('id', { count: 'exact', head: true })
    .eq('recipient', number)
    .gte('created_at', minutesAgo(60))
  if ((numberRecent ?? 0) >= LIMITS.perNumberPerHour) {
    return json({ error: 'This customer was already texted a few times in the last hour' }, 429)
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
    order_id: typeof payload.orderId === 'string' ? payload.orderId : null,
    customer_id: customer.id,
    sent_by: userId,
  })

  return error ? json({ error }, 502) : json({ ok: true })
})
