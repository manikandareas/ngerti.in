import { createHash } from 'node:crypto'

import { config } from '@/config'
import { db } from '@/lib/db'
import { consumePairQuota } from '@/lib/download-handoff-rate-limit'
import { sendEmail } from '@/lib/email'
import { logError } from '@/lib/observability'
import { joinedLetter, renderLetter } from '@/lib/waitlist-email'

import type { waitlistRequestSchema } from '@/lib/api/waitlist'
import type { z } from 'zod'

export type WaitlistRequest = z.output<typeof waitlistRequestSchema>

// The address is the id, so joining twice cannot create a second entry.
// `confirmedAt` is set once the joined letter is handed to the mail provider.
type WaitlistEntry = { _id: string; useCase?: string; createdAt: Date; confirmedAt?: Date }

const entries = () => db().collection<WaitlistEntry>('waitlist')

const WINDOW_SECONDS = 60 * 60

// The global cap bounds the list even if client addresses are spoofed.
export function consumeWaitlistRateLimit(clientIp: string) {
  const clientHash = createHash('sha256').update(clientIp).digest('hex')

  return consumePairQuota(
    { key: `waitlist:client:${clientHash}`, limit: 10, windowSeconds: WINDOW_SECONDS },
    { key: 'waitlist:global', limit: 500, windowSeconds: WINDOW_SECONDS },
  )
}

/**
 * Keeps the first entry: anyone can type an address, so a repeat must not change
 * it or send another letter. The letter goes out in the background, so neither a
 * mail failure nor the response time shows up in the signup.
 */
export async function joinWaitlist({ email, useCase }: WaitlistRequest): Promise<void> {
  const { upsertedCount } = await entries().updateOne(
    { _id: email },
    { $setOnInsert: { ...(useCase ? { useCase } : {}), createdAt: new Date() } },
    { upsert: true },
  )

  if (upsertedCount) void sendJoinedLetter(email)
}

// shortcut: one attempt. Entries without `confirmedAt` missed their letter; add a
// retry job if the log shows that happening.
async function sendJoinedLetter(email: string): Promise<void> {
  try {
    const { workspaceOrigin, publicBaseUrl, wwwOrigin } = config.auth
    const letter = renderLetter(joinedLetter(wwwOrigin), {
      email,
      assets: workspaceOrigin ?? publicBaseUrl,
    })

    await sendEmail({ to: email, ...letter })
    await entries().updateOne({ _id: email }, { $set: { confirmedAt: new Date() } })
  } catch (error) {
    logError('waitlist.joined_email_failed', error)
  }
}
