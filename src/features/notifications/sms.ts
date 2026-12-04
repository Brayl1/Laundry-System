import { db } from '@/lib/untyped'

/** SMS stays off until the edge function is deployed and this is set in .env.local. */
export const smsEnabled = import.meta.env.VITE_SMS_ENABLED === 'true'

export type SmsKind = 'dropoff' | 'ready' | 'reminder'

export interface SmsRequest {
  to: string
  message: string
  kind: SmsKind
  orderId?: string | null
  customerId?: string | null
}

export type SmsResult = { ok: true } | { ok: false; error: string }

/**
 * Sends through the `send-sms` edge function. The function holds the Semaphore key, checks that the caller is
 * an active staff member, limits how often texts go out, and writes the log line itself (issue #14). The browser
 * no longer writes to sms_log.
 */
export async function sendSms(req: SmsRequest): Promise<SmsResult> {
  if (!smsEnabled) return { ok: false, error: 'SMS is turned off. Set VITE_SMS_ENABLED=true and deploy the send-sms function.' }

  try {
    const { data, error: fnError } = await db.functions.invoke('send-sms', {
      body: { to: req.to, message: req.message, kind: req.kind, orderId: req.orderId ?? null, customerId: req.customerId ?? null },
    })
    if (fnError) {
      // A non-2xx answer carries the function's own message in the response body.
      const response = (fnError as { context?: Response }).context
      const detail = response ? await response.json().then((b: { error?: string }) => b.error).catch(() => undefined) : undefined
      return { ok: false, error: detail ?? fnError.message }
    }
    if (data && typeof data === 'object' && 'error' in data) return { ok: false, error: String((data as { error: unknown }).error) }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not send the SMS' }
  }
}
