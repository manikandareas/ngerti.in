// Google accounts connected through Composio, as sources of proactive signals.
// Gmail pushes through one Composio trigger instance per account (delivered to
// /webhooks/composio, see proactive-mail-events.ts); Calendar is polled (see
// proactive-calendar.ts). Each account feeds exactly one Bot, so two Bots never
// draft the same reply. A signal only wakes the Bot; it reads with its own tools.
import { config } from '@/config'
import { hasChiefRole } from '@/lib/agent/chief-store'
import { getTeamMembership } from '@/lib/identity/teams'
import { agentConversations } from '@/lib/agent/db'
import { PROACTIVE_DEDUPE_PREFIX } from '@/lib/agent/proactive'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { composioRequest } from '@/lib/composio'
import { composioEnabled, composioIdentity, connections } from '@/lib/composio-connectors'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { personalCredentials } from '@/models/personal-credentials'

import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { ObjectId } from 'mongodb'

export const GMAIL_TRIGGER = 'GMAIL_NEW_GMAIL_MESSAGE'

export type Toolkit = 'gmail' | 'googlecalendar'

/** Composio `webhook-id`s already handled; retries of one are acknowledged, not re-run. */
export const composioDeliveries = () =>
  db().collection<{ _id: string; receivedAt: Date }>('agent_composio_deliveries')

export async function setupComposioDeliveryIndexes() {
  await composioDeliveries().createIndex({ receivedAt: 1 }, { expireAfterSeconds: 3 * 24 * 60 * 60 })
}

/** A Google account Composio holds: a Connector row or a member's own Google credential. */
export type ComposioAccount = {
  source: 'connection' | 'personal'
  _id: ObjectId
  teamId: string
  userId: string
  /** A team Connector may feed any member's Bot that selected it. */
  scope: 'team' | 'personal'
  accountId: string
  /** personal_credentials provider, or the Connector toolkit. */
  provider: string
  mailTriggerId?: string
}

export const PERSONAL_PROVIDER: Record<Toolkit, string> = {
  gmail: 'gmail',
  googlecalendar: 'google-calendar',
}

export function mailSignalsEnabled() {
  return composioEnabled() && Boolean(config.byos.composio.webhookSecret)
}

// shortcut: unindexed lookups by account id scan both collections, fine while they hold
// a few thousand rows; add sparse indexes on accountId / composioAccountId before that.
/** Active Composio-held accounts, optionally of one toolkit or one connected account. */
export async function composioAccounts(filter: {
  toolkit?: Toolkit
  accountId?: string
  teamId?: string
}) {
  const team = filter.teamId ? { teamId: filter.teamId } : {}
  const rows = await connections()
    .find({
      ...team,
      status: 'active',
      directMcp: { $exists: false },
      ...(filter.toolkit ? { toolkit: filter.toolkit } : {}),
      accountId: filter.accountId ?? { $ne: '' },
    })
    .toArray()
  const own = await personalCredentials()
    .find({
      teamId: filter.teamId ?? { $exists: true },
      ...(filter.toolkit ? { provider: PERSONAL_PROVIDER[filter.toolkit] as 'gmail' } : {}),
      composioAccountId: filter.accountId ?? { $exists: true, $ne: '' },
    })
    .toArray()

  return [
    ...rows.map(
      (row): ComposioAccount => ({
        source: 'connection',
        _id: row._id,
        teamId: row.teamId,
        userId: row.userId,
        scope: row.scope,
        accountId: row.accountId,
        provider: row.toolkit,
        ...(row.mailTriggerId ? { mailTriggerId: row.mailTriggerId } : {}),
      }),
    ),
    ...own.flatMap((doc): ComposioAccount[] =>
      doc.teamId && doc.composioAccountId
        ? [
            {
              source: 'personal',
              _id: doc._id,
              teamId: doc.teamId,
              userId: doc.userId,
              scope: 'personal',
              accountId: doc.composioAccountId,
              provider: doc.provider,
              ...(doc.mailTriggerId ? { mailTriggerId: doc.mailTriggerId } : {}),
            },
          ]
        : [],
    ),
  ]
}

export function selects(bot: AgentConversation, account: ComposioAccount) {
  const access = bot.credentialAccess

  if (account.source === 'connection')
    return access?.composioConnectionIds?.includes(account._id.toHexString()) === true

  // A member's own Google credential: unset selection means every own credential.
  return (
    bot.userId === account.userId &&
    (access?.personalCredentialIds === undefined ||
      (access.personalCredentialIds as string[]).includes(account.provider))
  )
}

/** One receiver per account. A role change never displaces an eligible specialist. */
export const proactiveReceivers = () =>
  db().collection<{
    _id: string
    teamId: string
    botSessionId: string
  }>('agent_proactive_receivers')

export async function receivingBot(account: ComposioAccount, persist = true) {
  if (!(await getTeamMembership(account.userId, account.teamId))) return
  const routines = await agentTriggers()
    .find(
      {
        teamId: account.teamId,
        ...(account.scope === 'personal' ? { userId: account.userId } : {}),
        dedupeKey: { $regex: `^${PROACTIVE_DEDUPE_PREFIX}` },
        enabled: true,
        ...(account.provider === 'gmail' ? { 'proactive.mail': { $ne: false } } : {}),
      },
      { projection: { targetSessionId: 1, userId: 1, timeZone: 1, proactive: 1, dedupeKey: 1 } },
    )
    .toArray()
  const bySession = new Map(
    routines
      .filter(
        (row) =>
          row.targetSessionId &&
          row.proactive &&
          row.dedupeKey === PROACTIVE_DEDUPE_PREFIX + row.targetSessionId,
      )
      .map((row) => [row.targetSessionId, row]),
  )

  if (!bySession.size) return
  const bots = (
    await agentConversations()
      .find({
        teamId: account.teamId,
        sessionId: { $in: [...bySession.keys()] as string[] },
        avatar: { $exists: true },
        kind: { $exists: false },
        parentSessionId: { $exists: false },
        archivedAt: { $exists: false },
      })
      .toArray()
  ).filter(
    (bot) =>
      bySession.get(bot.sessionId)?.userId === bot.userId &&
      !(bot.botOnboarding === 'pending' && !bot.runtimeId) &&
      selects(bot, account),
  )
  const eligible = []

  for (const candidate of bots) {
    if (await getTeamMembership(candidate.userId, account.teamId)) eligible.push(candidate)
  }
  if (!eligible.length) return
  eligible.sort((a, b) => a.sessionId.localeCompare(b.sessionId))
  const _id = [account.teamId, account.source, account._id.toHexString()].join(':')
  const receivers = proactiveReceivers()
  const current = await receivers.findOne({ _id })
  let bot = eligible.find((row) => row.sessionId === current?.botSessionId)

  if (!bot) {
    for (const row of eligible) {
      if (await hasChiefRole(row, { userId: row.userId, teamId: account.teamId })) {
        bot = row
        break
      }
    }
    bot ??= eligible[0]!
    if (persist) {
      // A simultaneous first delivery or reassignment can win. Reuse its choice only if still eligible.
      if (current)
        await receivers.updateOne(
          { _id, botSessionId: current.botSessionId },
          { $set: { botSessionId: bot.sessionId } },
        )
      else
        await receivers.updateOne(
          { _id },
          { $setOnInsert: { teamId: account.teamId, botSessionId: bot.sessionId } },
          { upsert: true },
        )
      const saved = await receivers.findOne({ _id })

      bot = eligible.find((row) => row.sessionId === saved?.botSessionId)
    }
  }
  const routine = bot && bySession.get(bot.sessionId)

  return bot && routine ? { bot, routine: routine as AgentTrigger } : undefined
}

function setMailTrigger(account: ComposioAccount, mailTriggerId: string | null) {
  const update = mailTriggerId ? { $set: { mailTriggerId } } : { $unset: { mailTriggerId: '' as const } }

  return account.source === 'connection'
    ? connections().updateOne({ _id: account._id }, update)
    : personalCredentials().updateOne({ _id: account._id }, update)
}

/** Subscribes a Gmail account to new-mail events. Idempotent at Composio. */
export async function ensureMailTrigger(account: ComposioAccount) {
  if (!mailSignalsEnabled() || account.provider !== 'gmail' || !(await receivingBot(account)))
    return
  const res = await composioRequest<{ trigger_id: string }>(
    'POST',
    `/trigger_instances/${GMAIL_TRIGGER}/upsert`,
    {
      connected_account_id: account.accountId,
      user_id: composioIdentity(account.teamId, account.userId),
      trigger_config: { labelIds: 'INBOX' },
    },
  )

  if (res.trigger_id !== account.mailTriggerId) await setMailTrigger(account, res.trigger_id)
}

/** Never throws: a failed subscription is retried by the daily reconcile. */
export function ensureMailTriggerQuietly(account: ComposioAccount) {
  return ensureMailTrigger(account).catch((error: unknown) => {
    logError('agent.proactive.mail_trigger_failed', error, { source: account.source })
  })
}

/** Ensures the trigger of a Gmail account that just became active. Never throws. */
export async function ensureMailTriggerFor(accountId: string) {
  if (!mailSignalsEnabled()) return
  const accounts = await composioAccounts({ toolkit: 'gmail', accountId }).catch((error: unknown) => {
    logError('agent.proactive.mail_trigger_failed', error)

    return []
  })

  for (const account of accounts) await ensureMailTriggerQuietly(account)
}

/** Deletes a trigger instance before its account goes; one already gone counts as done. */
export async function removeMailTrigger(mailTriggerId: string | undefined) {
  if (!mailTriggerId || !composioEnabled()) return
  await composioRequest(
    'DELETE',
    `/trigger_instances/manage/${encodeURIComponent(mailTriggerId)}`,
  ).catch((error: unknown) => {
    const status =
      error instanceof AppError
        ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus
        : undefined

    if (status !== 404 && status !== 410) throw error
  })
}

/** Active Gmail accounts without a trigger get one (a missed or failed subscribe). */
export async function reconcileMailTriggers() {
  if (!mailSignalsEnabled()) return
  for (const account of await composioAccounts({ toolkit: 'gmail' }))
    if (!account.mailTriggerId) await ensureMailTriggerQuietly(account)
}

export const oneLine = (text: unknown, max: number) =>
  typeof text === 'string' ? text.replace(/\s+/gu, ' ').trim().slice(0, max) : ''
