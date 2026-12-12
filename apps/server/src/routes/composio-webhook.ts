import { createHmac, timingSafeEqual } from 'node:crypto'

import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { GMAIL_TRIGGER, composioDeliveries as deliveries, mailSignalsEnabled } from '@/lib/proactive-mail'
import { onAccountExpired, onGmailMessage } from '@/lib/proactive-mail-events'

const TOLERANCE_S = 5 * 60

/**
 * Composio (Standard Webhooks) signs `${id}.${timestamp}.${body}` with HMAC-SHA256;
 * the header may carry several space-separated `v1,<base64>` signatures.
 */
export function verifyComposioSignature(
  secret: string,
  headers: { id?: string; timestamp?: string; signature?: string },
  body: string,
  now = Date.now(),
) {
  const { id, timestamp, signature } = headers
  const sentAt = Number(timestamp)

  if (!id || !signature || !Number.isFinite(sentAt)) return false
  if (Math.abs(now / 1000 - sentAt) > TOLERANCE_S) return false
  const expected = createHmac('sha256', secret).update(`${id}.${String(timestamp)}.${body}`).digest()

  return signature.split(' ').some((entry) => {
    const [version, value] = entry.split(',', 2)
    const received = version === 'v1' && value ? Buffer.from(value, 'base64') : undefined

    return received?.length === expected.length && timingSafeEqual(received, expected)
  })
}

type Envelope = {
  type?: string
  metadata?: { trigger_slug?: string; connected_account_id?: string; user_id?: string }
  data?: unknown
}

function handle(envelope: Envelope): Promise<string> {
  if (envelope.type === 'composio.connected_account.expired')
    return onAccountExpired((envelope.data as { id?: string } | undefined)?.id)
  if (envelope.type === 'composio.trigger.message' && envelope.metadata?.trigger_slug === GMAIL_TRIGGER)
    return onGmailMessage(envelope.metadata, envelope.data ?? {})

  return Promise.resolve('ignored')
}

// Public endpoint: authenticated only by the subscription's signing secret.
export const composioWebhookRoutes = new Hono()

composioWebhookRoutes.post('/', async (c) => {
  const secret = config.byos.composio.webhookSecret

  if (!secret || !mailSignalsEnabled()) throw new AppError(404, 'not_found', 'Not found')
  const body = await c.req.text()
  const id = c.req.header('webhook-id')

  if (
    !id ||
    !verifyComposioSignature(
      secret,
      { id, timestamp: c.req.header('webhook-timestamp'), signature: c.req.header('webhook-signature') },
      body,
    )
  )
    throw new AppError(401, 'invalid_signature', 'Invalid webhook signature')
  const fresh = await deliveries()
    .insertOne({ _id: id, receivedAt: new Date() })
    .then(
      () => true,
      (error: unknown) => {
        if ((error as { code?: number }).code === 11000) return false
        throw error
      },
    )

  if (!fresh) return c.json({ ok: true, duplicate: true })
  let envelope: Envelope

  try {
    envelope = JSON.parse(body) as Envelope
  } catch {
    return c.json({ ok: true, ignored: true })
  }
  // A failure forgets the delivery, so Composio's retry is processed instead of skipped.
  const outcome = await handle(envelope).catch(async (error: unknown) => {
    await deliveries().deleteOne({ _id: id })
    throw error
  })

  logEvent('info', 'agent.proactive.composio_webhook', { type: envelope.type, outcome })

  return c.json({ ok: true, ...(outcome === 'ignored' ? { ignored: true } : {}) })
})
