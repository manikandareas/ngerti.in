import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { cloudTransaction } from '@/lib/billing/storage'
import { applicable } from '@/lib/cloud-compute/notices'
import { devInboxEnabled, recordDevEmail } from '@/lib/dev-inbox'
import { escapeHtml, InvalidRecipientError, isEmailConfigured, sendEmail } from '@/lib/email'
import { SENDABLE_EMAIL } from '@/lib/email-otp-address'
import { currentMember, sameSeat } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { isCloud } from '@/lib/instance/cloud'
import { logEvent } from '@/lib/observability'

import { alertFailedNotices } from './incidents'
import { reasons } from './routine'
import { adminStore } from './store'

import type { Notification } from './store'
import type { Transaction } from '@/lib/billing/storage'

const BATCH = 20
// Longer than the 15-second provider timeout, so a live send never expires.
const CLAIM_MS = 2 * 60_000
const RATE_LIMIT_RETRY_MS = 60 * 60_000

type Outcome = Pick<Notification, 'state' | 'failure'>
type Claim = { notice: Notification; attempt: string; to: string }

/** The Routine owner's sign-in address, proven when the account was created. */
async function recipient(tx: Transaction, notice: Notification): Promise<string | Outcome> {
  const { teamId, userId, triggerId, ref } = notice
  const cancelled = { state: 'cancelled' } as const
  const opts = { session: tx.session }

  try {
    if (!sameSeat((await currentMember(tx, notice)).seat, notice)) return cancelled
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') return cancelled
    throw error
  }
  if (!(await applicable(tx, notice))) return cancelled
  if (triggerId) {
    const trigger = await agentTriggers().findOne(
      { _id: new ObjectId(triggerId), teamId, userId, enabled: false },
      opts,
    )

    if (!trigger?.executionAuthorizationError?.includes(ref)) return cancelled
  }
  const owner = await users().findOne(
    { _id: new ObjectId(userId) },
    { ...opts, projection: { email: 1 } },
  )
  const to = owner?.email.trim().toLowerCase() ?? ''

  return SENDABLE_EMAIL.test(to) ? to : { state: 'failed', failure: 'recipient' }
}

// Persist the attempt before contacting the provider. Only one worker can win
// this transition, and nothing ever returns an expired attempt to the queue.
function claimNext(): Promise<Claim | 'skipped' | undefined> {
  return cloudTransaction(async (tx) => {
    const { notifications } = adminStore()
    const opts = { session: tx.session }
    const notice = await notifications.findOne(
      { kind: 'email', state: 'queued' },
      { ...opts, sort: { at: 1 } },
    )

    if (!notice) return
    const to = await recipient(tx, notice)
    const queued = { _id: notice._id, state: 'queued' } as const

    if (typeof to !== 'string') {
      await notifications.updateOne(queued, { $set: to }, opts)

      return 'skipped'
    }
    const attempt = randomUUID()

    await notifications.updateOne(
      queued,
      { $set: { state: 'sending', attempt, claimedAt: tx.now } },
      opts,
    )

    return { notice, attempt, to }
  })
}

function content(notice: Notification) {
  if (notice.topic === 'ready')
    return {
      subject: 'Your private Computer is ready',
      lines: ['Open Ngertiin to follow your request. Check Plan & usage for the latest stop time.'],
    }
  if (notice.topic === 'retention') {
    if (!notice.retentionUntil) throw new Error('Missing retention deadline')

    return {
      subject: 'Your private Computer will be deleted soon',
      lines: [
        `Your retained disk is scheduled for deletion on ${notice.retentionUntil.toISOString()}.`,
        'Open Plan & usage to export your available files before the deadline.',
      ],
    }
  }

  return {
    subject: 'Your Ngertiin Routine is paused',
    lines: [
      'A Routine you own was paused before it could run.',
      notice.reason ? reasons[notice.reason] : 'Review the current allowance.',
      'Review Plan & usage in Ngertiin, then turn the Routine back on when you are ready. Missed work will not restart automatically.',
    ],
  }
}

function message(notice: Notification) {
  const { subject, lines } = content(notice)

  lines.push(`Support reference: ${notice.ref}`)
  const url = config.auth.publicBaseUrl
  const body = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('')

  return {
    subject,
    text: [...lines, url].join('\n\n'),
    html: `${body}<p><a href="${escapeHtml(url)}">Open Ngertiin</a></p>`,
  }
}

async function send({ notice, to }: Claim): Promise<Outcome> {
  const email = { to, ...message(notice) }

  if (!isEmailConfigured()) {
    if (!devInboxEnabled()) return { state: 'failed', failure: 'unconfigured' }
    recordDevEmail({ to, subject: email.subject, text: email.text })

    return { state: 'sent' }
  }
  try {
    await sendEmail(email, 'notificationFrom')

    return { state: 'sent' }
  } catch (error) {
    if (error instanceof InvalidRecipientError) return { state: 'failed', failure: 'recipient' }
    const status =
      error instanceof Error
        ? /^Resend send failed: HTTP (\d{3})/.exec(error.message)?.[1]
        : undefined

    // A rate limit is the one refusal that proves nothing was sent and can clear.
    if (status === '429' && Date.now() - notice.at.getTime() < RATE_LIMIT_RETRY_MS)
      return { state: 'queued' }

    return { state: 'failed', failure: status?.startsWith('4') ? 'refused' : 'uncertain' }
  }
}

async function deliver(claim: Claim) {
  const outcome = await send(claim)
  const { notice, attempt } = claim

  await adminStore().notifications.updateOne(
    { _id: notice._id, state: 'sending', attempt },
    { $set: outcome },
    { writeConcern: { w: 'majority' } },
  )
  if (outcome.failure)
    logEvent('warn', 'cloud.notification.failed', { ref: notice.ref, failure: outcome.failure })

  return outcome.state
}

/**
 * Deliver one bounded batch of Cloud emails. Uncertain attempts are
 * never repeated: they reopen the original incident for the operator instead.
 */
export async function runCloudNotifications(): Promise<void> {
  if (!isCloud()) return
  try {
    await adminStore().notifications.updateMany(
      {
        kind: 'email',
        state: 'sending',
        claimedAt: { $lte: new Date(Date.now() - CLAIM_MS) },
      },
      { $set: { state: 'failed', failure: 'uncertain' } },
    )
    for (let i = 0; i < BATCH; i++) {
      const claim = await claimNext()

      if (!claim) break
      if (claim !== 'skipped' && (await deliver(claim)) === 'queued') break
    }
  } finally {
    await cloudTransaction(alertFailedNotices)
  }
}
