import { createHmac } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { proactiveDedupeKey } from '@/lib/agent/proactive'
import { proactiveSignals, setupProactiveSignalIndexes } from '@/lib/agent/proactive-signals'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { connections } from '@/lib/composio-connectors'
import { chiefSelections, proactiveOwners } from '@/lib/agent/chief-store'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { personalCredentials } from '@/models'
import { composioWebhookRoutes } from '@/routes/composio-webhook'

import { composioDeliveries, proactiveReceivers } from './proactive-mail'
import { onGmailMessage } from './proactive-mail-events'
import { botMonitoring } from './proactive-monitoring'

const teamId = new ObjectId().toHexString()
const ownerId = new ObjectId().toHexString()
const userId = `${teamId}:${ownerId}`
const hourAgo = (hours: number) => new Date(Date.now() - hours * 3600_000)

async function bot(sessionId: string, extra: Record<string, unknown> = {}, proactive = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId: ownerId,
    teamId,
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    avatar: '07-ada',
    createdAt: hourAgo(10),
    lastActiveAt: hourAgo(1),
    ...extra,
  })
  await agentTriggers().insertOne({
    _id: new ObjectId(),
    userId: ownerId,
    teamId,
    name: 'Proactive check-ins',
    triggerType: 'heartbeat',
    targetSessionId: sessionId,
    messageTemplate: 'x',
    enabled: true,
    dedupeKey: proactiveDedupeKey(sessionId),
    heartbeatIntervalSeconds: 3600,
    heartbeatNextAt: new Date(Date.now() + 3600_000),
    proactive: { activeHours: { from: 0, until: 24 }, ...proactive },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

const message = (id: string, labels = ['INBOX', 'UNREAD']) => ({
  message_id: id,
  thread_id: `thread-${id}`,
  label_ids: labels,
  sender: 'budi@example.com',
  subject: 'Bab 3',
  message_text: 'Sudah saya baca.',
})
const receivedBy = async (id: string) =>
  (await proactiveSignals().findOne({ teamId, kind: 'email_received', 'ref.id': id }))?.botSessionId

describe.skipIf(!process.env.TEST_MONGODB_URI)('proactive mail', () => {
  const connectionId = new ObjectId()
  const original = { ...config.byos.composio }

  beforeAll(async () => {
    await connectDb()
    Object.assign(config.byos.composio, { apiKey: 'test', webhookSecret: 'local-test-secret' })
    const userId = new ObjectId(ownerId)

    await db()
      .collection('teams')
      .insertOne({
        _id: new ObjectId(teamId),
        name: 'Signals',
        ownerID: userId,
        avatarUrl: '',
        contactEmails: [],
        members: [{ userId, role: 'ADMINISTRATOR', joinedAt: new Date() }],
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    await setupProactiveSignalIndexes()
    // Selects the team Gmail Connector; most recently active.
    await bot('bot-recent', {
      credentialAccess: { composioConnectionIds: [connectionId.toHexString()], personalCredentialIds: [] },
    })
    // Older, unset personal selection: may use the owner's own Gmail.
    await bot('bot-old', { lastActiveAt: hourAgo(5) })
    await connections().insertOne({
      _id: connectionId,
      teamId,
      userId: ownerId,
      scope: 'personal',
      toolkit: 'gmail',
      label: 'Gmail',
      logo: '',
      accountId: `${teamId}-ca-connector`,
      authConfigId: 'ac',
      status: 'active',
      createdAt: new Date(),
    })
    await personalCredentials().insertOne({
      _id: new ObjectId(),
      userId: ownerId,
      provider: 'gmail',
      providerUserId: `${teamId}-ca-own`,
      login: 'me@example.com',
      teamId,
      composioAccountId: `${teamId}-ca-own`,
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await proactiveSignals().deleteMany({ teamId })
    await connections().deleteMany({ teamId })
    await personalCredentials().deleteMany({ teamId })
    await db()
      .collection('teams')
      .deleteOne({ _id: new ObjectId(teamId) })
    await proactiveOwners().deleteMany({ teamId })
    await proactiveReceivers().deleteMany({ teamId })
    await chiefSelections().deleteOne({ _id: ownerId })
    Object.assign(config.byos.composio, original)
    await closeDb()
  })

  test('missing webhook configuration suspends intake and polling without changing the account', async () => {
    const { sweepMeetings } = await import('./proactive-calendar')
    const { onAccountExpired } = await import('./proactive-mail-events')
    const saved = config.byos.composio.webhookSecret
    const accountId = teamId + '-ca-connector'

    try {
      config.byos.composio.webhookSecret = ''
      expect(
        await onGmailMessage(
          { connected_account_id: accountId, user_id: userId },
          message('disabled'),
        ),
      ).toBe('ignored')
      expect(await onAccountExpired(accountId)).toBe('ignored')
      await sweepMeetings()
      expect(await botMonitoring(teamId, ownerId, 'bot-recent')).toMatchObject({
        gmail: 'unavailable',
      })
      expect(await proactiveSignals().countDocuments({ teamId })).toBe(0)
      expect((await connections().findOne({ teamId, accountId }))?.status).toBe('active')
    } finally {
      config.byos.composio.webhookSecret = saved
    }
  })

  test('an unknown account or a different Composio user is ignored', async () => {
    expect(await onGmailMessage({ connected_account_id: 'ca-unknown', user_id: userId }, message('m0'))).toBe(
      'ignored',
    )
    expect(
      await onGmailMessage(
        { connected_account_id: `${teamId}-ca-connector`, user_id: `${teamId}:intruder` },
        message('m0'),
      ),
    ).toBe('ignored')
  })

  test('promotions never reach a Bot', async () => {
    expect(
      await onGmailMessage(
        { connected_account_id: `${teamId}-ca-connector`, user_id: userId },
        message('m-promo', ['INBOX', 'CATEGORY_PROMOTIONS']),
      ),
    ).toBe('filtered')
  })

  test('each account feeds exactly one Bot that can use it', async () => {
    await onGmailMessage(
      { connected_account_id: `${teamId}-ca-connector`, user_id: userId },
      message('m1'),
    )
    await onGmailMessage(
      { connected_account_id: `${teamId}-ca-own`, user_id: userId },
      message('m2'),
    )

    expect(await receivedBy('m1')).toBe('bot-recent')
    // bot-recent selected no personal credentials, so the owner's own Gmail goes to bot-old.
    expect(await receivedBy('m2')).toBe('bot-old')
    expect(
      await proactiveSignals().countDocuments({ teamId, 'ref.id': { $in: ['m1', 'm2'] } }),
    ).toBe(2)
  })

  test('shows monitoring status without selecting a receiver or exposing account identifiers', async () => {
    const before = await proactiveReceivers().countDocuments({ teamId })

    expect(await botMonitoring(teamId, ownerId, 'bot-recent')).toEqual({
      gmail: 'connecting',
      calendar: undefined,
    })
    await connections().updateOne({ _id: connectionId }, { $set: { mailTriggerId: 'gmail-hook' } })
    try {
      expect(await botMonitoring(teamId, ownerId, 'bot-recent')).toEqual({
        gmail: 'active',
        calendar: undefined,
      })
      expect(await botMonitoring(teamId, 'unrelated', 'bot-recent')).toBeUndefined()
      expect(await proactiveReceivers().countDocuments({ teamId })).toBe(before)
    } finally {
      await connections().updateOne({ _id: connectionId }, { $unset: { mailTriggerId: '' } })
    }
  })

  test('promotion preserves an eligible receiver, and a newly eligible Chief can take over after opt out', async () => {
    await onGmailMessage(
      { connected_account_id: `${teamId  }-ca-own`, user_id: userId },
      message('before-promotion'),
    )
    expect(await receivedBy('before-promotion')).toBe('bot-old')
    await bot('chief', { isChiefOfStaff: true, generalAccess: 'none', lastActiveAt: hourAgo(9) })
    const { ensureChief } = await import('./agent/chief-setup')

    await ensureChief({ teamId, ownerId })
    await onGmailMessage(
      { connected_account_id: `${teamId}-ca-own`, user_id: userId },
      message('m3'),
    )
    expect(await receivedBy('m3')).toBe('bot-old')
    expect(await botMonitoring(teamId, ownerId, 'chief')).toMatchObject({ gmail: 'elsewhere' })

    await agentTriggers().updateOne(
      { teamId, dedupeKey: proactiveDedupeKey('bot-old') },
      { $set: { 'proactive.mail': false } },
    )
    await onGmailMessage(
      { connected_account_id: `${teamId  }-ca-own`, user_id: userId },
      message('after-opt-out'),
    )
    expect(await receivedBy('after-opt-out')).toBe('chief')
    await agentTriggers().updateOne(
      { teamId, dedupeKey: proactiveDedupeKey('bot-old') },
      { $set: { 'proactive.mail': true } },
    )

    await agentTriggers().updateOne(
      { teamId, dedupeKey: proactiveDedupeKey('chief') },
      { $set: { 'proactive.mail': false } },
    )
    expect(
      await onGmailMessage(
        { connected_account_id: `${teamId}-ca-own`, user_id: userId },
        message('m4'),
      ),
    ).toBe('recorded')
    expect(await receivedBy('m4')).toBe('bot-old')
  })

  test('the webhook checks the signature and acknowledges a retried delivery once', async () => {
    const saved = { ...config.byos.composio }
    const secret = `whsec-${teamId}`

    Object.assign(config.byos.composio, { apiKey: saved.apiKey ?? 'test', webhookSecret: secret })
    try {
      const id = `msg_${teamId}`
      const body = JSON.stringify({
        type: 'composio.trigger.message',
        metadata: {
          trigger_slug: 'GMAIL_NEW_GMAIL_MESSAGE',
          connected_account_id: `${teamId}-ca-connector`,
          user_id: userId,
        },
        data: message('m5'),
      })
      const ts = String(Math.floor(Date.now() / 1000))
      const send = (signature: string) =>
        new Hono().route('/', composioWebhookRoutes).onError(errorHandler).request('/', {
          method: 'POST',
          body,
          headers: { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': signature },
        })
      const signed = `${id}.${ts}.${body}`
      const valid = `v1,${createHmac('sha256', secret).update(signed).digest('base64')}`

      expect((await send('v1,AAAA')).status).toBe(401)
      expect(await (await send(valid)).json()).toEqual({ ok: true })
      expect(await (await send(valid)).json()).toEqual({ ok: true, duplicate: true })
      expect(await receivedBy('m5')).toBe('bot-recent')
    } finally {
      Object.assign(config.byos.composio, saved)
      await composioDeliveries().deleteMany({ _id: { $regex: teamId } })
    }
  })
})
