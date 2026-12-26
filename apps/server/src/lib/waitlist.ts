import { createHash } from 'node:crypto'

import { config } from '@/config'
import { consumePairQuota } from '@/lib/download-handoff-rate-limit'
import { sendEmail } from '@/lib/email'
import { logError, logEvent } from '@/lib/observability'
import { joinedLetter, renderLetter } from '@/lib/waitlist-email'
import { visitors, waitlist } from '@/lib/waitlist-store'

import type { waitlistRequestSchema } from '@/lib/api/waitlist'
import type { z } from 'zod'

export type WaitlistRequest = z.output<typeof waitlistRequestSchema>

const WINDOW_SECONDS = 60 * 60

// The global cap bounds the list even if client addresses are spoofed.
export function consumeWaitlistRateLimit(clientIp: string, visit = false) {
  const clientHash = createHash('sha256').update(clientIp).digest('hex')
  const prefix = visit ? 'waitlist:visit' : 'waitlist'

  return consumePairQuota(
    {
      key: `${prefix}:client:${clientHash}`,
      limit: visit ? 120 : 10,
      windowSeconds: WINDOW_SECONDS,
    },
    { key: `${prefix}:global`, limit: visit ? 10000 : 500, windowSeconds: WINDOW_SECONDS },
  )
}

export async function recordVisit(visitorId: string, joined = false) {
  const now = new Date()
  const _id = createHash('sha256').update(visitorId).digest('hex')

  await visitors().updateOne(
    { _id },
    { $max: { lastSeenAt: now, ...(joined && { lastSignupAt: now }) } },
    { upsert: true },
  )
}

/**
 * Keeps the first entry: anyone can type an address, so a repeat must not change
 * it or send another letter. The letter goes out in the background, so neither a
 * mail failure nor the response time shows up in the signup.
 */
export async function joinWaitlist({ email, useCase, visitorId }: WaitlistRequest): Promise<void> {
  const { upsertedCount } = await waitlist().updateOne(
    { _id: email },
    { $setOnInsert: { ...(useCase ? { useCase } : {}), createdAt: new Date() } },
    { upsert: true },
  )

  if (!upsertedCount) return
  void sendJoinedLetter(email)
  if (visitorId && config.cloud.enabled)
    void recordVisit(visitorId, true).catch(() => {
      logEvent('warn', 'waitlist.visit_failed')
    })
}

// shortcut: one attempt, reconcile missing receipts with the provider before retrying.
async function sendJoinedLetter(email: string): Promise<void> {
  try {
    const { workspaceOrigin, publicBaseUrl, wwwOrigin } = config.auth
    const letter = renderLetter(joinedLetter(wwwOrigin), {
      email,
      assets: workspaceOrigin ?? publicBaseUrl,
    })

    const providerMessageId = await sendEmail({ to: email, ...letter })

    await waitlist().updateOne(
      { _id: email },
      { $set: { providerAcceptedAt: new Date(), ...(providerMessageId && { providerMessageId }) } },
    )
  } catch (error) {
    logError('waitlist.joined_email_failed', error)
  }
}
