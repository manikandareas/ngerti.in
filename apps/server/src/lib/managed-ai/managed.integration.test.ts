import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { config } from '@/config'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  defaultProviderAccessDeps,
  defaultProviderUsageStore,
  prepareProviderTurnDispatch,
  requireProviderAccess,
} from '@/lib/agent/providers'
import { verifyLlmProxyToken } from '@/lib/agent/providers/llm-proxy-token'
import { activitySchema, summarySchema } from '@/lib/api/cloud'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { select } from '@/lib/cloud-admin/customers'
import {
  computer,
  customer,
  enabled,
  fund,
  startFixture,
} from '@/lib/cloud-admin/fixture.test-support'
import { guardCloudRoutine } from '@/lib/cloud-admin/routine'
import { closeDb } from '@/lib/db'
import { cloudSummary } from '@/lib/entitlements/summary'
import { errorHandler } from '@/lib/errors'
import { createUserSession } from '@/lib/identity/sessions'
import { dispatchCall, reserveCall } from '@/lib/metering/calls'
import { settleCall } from '@/lib/metering/holds'
import { verifyBalance } from '@/lib/metering/recovery'
import { cancelRun } from '@/lib/metering/stop'
import { createInternalLlmProxyRoutes } from '@/routes/internal-llm-proxy'
import { sessionCookie } from '@/routes/workspace-client'

import { cloudActivity } from './activity'
import { decideManagedNotice } from './consent'

import type { FixtureTransport } from './proxy'

const active = enabled && config.cloud.aiProvider?.baseUrl === 'https://fixture.example/v1'
const integration = test.skipIf(!active)

beforeAll(async () => {
  if (active) await startFixture()
})
const cleanup: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const retire of cleanup.splice(0)) await retire()
})
afterAll(async () => {
  if (active) await closeDb()
})

const model = 'deepseek-flash-test'
const messages = [{ role: 'user', content: 'Read the synthetic table.' }]
const body = { model, stream: true, messages }

function sse(complete = true, finish = 'stop', totals = 25, output = 5) {
  const id = randomUUID()
  const frame = (choices: unknown[], usage?: unknown) =>
    `data: ${JSON.stringify({ id, model, choices, usage })}\r\n\r\n`
  const value =
    frame([{ index: 0, delta: { role: 'assistant', content: 'Selesai ✓' } }]) +
    frame([{ index: 0, delta: {}, finish_reason: finish }]) +
    (complete
      ? `${frame([], {
          prompt_tokens: 20,
          completion_tokens: output,
          total_tokens: totals,
          prompt_cache_hit_tokens: 12,
          prompt_cache_miss_tokens: 8,
          completion_tokens_details: { reasoning_tokens: 2 },
        })}data: [DONE]\n\n`
      : '')
  const bytes = new TextEncoder().encode(value)
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7))
      controller.close()
    },
  })

  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
}

function forbidden(): never {
  throw new Error('No customer transport or stored credential allowed')
}

function proxy(transport: FixtureTransport) {
  const routes = createInternalLlmProxyRoutes({
    access: defaultProviderAccessDeps,
    usage: defaultProviderUsageStore,
    decryptSecret: forbidden,
    fetchUpstream: forbidden,
    managedFixture: transport,
  }).onError(errorHandler)

  return (token: string, data: unknown = body, path = '/managed/custom-openai/chat/completions') =>
    routes.request(path, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
}
async function prepare() {
  const sample = await fund(await customer())
  const { teamId, userId } = sample
  const member = { teamId, userId }
  const summary = summarySchema.parse(await cloudSummary(member))
  const offer = summary.offer!

  expect(summary.actions.managedAI).toBe(true)
  expect(offer.runtimeId).toBeNull()
  expect(offer.accepted).toBe(false)
  const decision = {
    revision: summary.revision,
    version: offer.version,
    decisionRevision: 0,
    accepted: true,
  }

  await decideManagedNotice(member, randomUUID(), decision)
  const { machine, conversation, routine, retire } = await computer(sample)

  cleanup.push(retire)
  const { connectionId } = offer
  const runtimeId = (await cloudSummary(member)).offer!.runtimeId!
  const { sessionId } = conversation

  await agentConversations().updateOne(
    { sessionId },
    { $set: { runtimeId, providerConnectionId: connectionId } },
  )
  const controller = new AbortController()
  const start = (
    options: {
      triggerId?: string
      background?: boolean
      runtimeId?: string
      sessionId?: string
    } = {},
  ) =>
    prepareProviderTurnDispatch({
      actorId: userId,
      teamId,
      connectionId,
      runId: randomUUID(),
      backendBaseUrl: 'https://backend.invalid',
      harness: 'pi',
      managedTurn: { sessionId, runtimeId, controller, ...options },
    })

  return {
    start,
    member,
    controller,
    decision,
    sample,
    machine,
    sessionId,
    connectionId,
    runtimeId,
    routine,
    period: summary.period!.id,
  }
}

integration(
  'V9/V13: private catalog, separate consent, no optional header, scheduled revocation',
  async () => {
    const { start, member, decision, sample, sessionId, connectionId, runtimeId, routine } =
      await prepare()

    await expect(
      requireProviderAccess(member.userId, member.teamId, connectionId, 'manage'),
    ).rejects.toThrow()
    await expect(
      requireProviderAccess(sample.contactId, member.teamId, connectionId, 'use'),
    ).rejects.toThrow()
    await expect(start({ runtimeId: 'other' })).rejects.toThrow()
    await expect(start({ background: true })).rejects.toThrow()
    const trigger = await routine()
    const turn = await start({ background: true, triggerId: trigger._id!.toHexString() })

    expect(JSON.stringify(turn)).not.toContain('fixture-no-key')
    expect(turn.connection.encryptedSecret).toBeUndefined()
    expect(turn.connection.baseUrl).toBeUndefined()
    await decideManagedNotice(member, randomUUID(), {
      ...decision,
      accepted: false,
      decisionRevision: 1,
    })
    const call = proxy(() => {
      throw new Error('Unexpected dispatch')
    })
    const response = await call(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)

    expect(response.status).toBe(403)
    expect(await response.text()).toContain('ai_consent_required')
    await decideManagedNotice(member, randomUUID(), { ...decision, decisionRevision: 2 })
    expect((await call(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)).status).toBe(409)
    await decideManagedNotice(member, randomUUID(), {
      ...decision,
      accepted: false,
      decisionRevision: 3,
    })
    await turn.release(false)
    await expect(start()).rejects.toThrow()
    await expect(decideManagedNotice(member, randomUUID(), decision)).rejects.toThrow()
    await expect(guardCloudRoutine(trigger, { ...member, runtimeId })).rejects.toThrow()
    const stopped = await cloudSummary(member)

    expect(stopped.notices?.[0]?.reason).toBe('ai_consent_required')
    expect(stopped.routines).toMatchObject([
      { name: trigger.name, enabled: false, ref: stopped.notices?.[0]?.ref },
    ])
    expect(
      (await cloudSummary({ teamId: member.teamId, userId: sample.contactId })).routines,
    ).toEqual([])
    expect(await cloudStore().holds.countDocuments({ ...member, unit: 'ai_nano_usd' })).toBe(0)
    expect(await cloudStore().runs.countDocuments({ sessionId, source: 'routine' })).toBe(1)
  },
)

integration(
  'V13/V15: reconstruct a bounded request, stream, settle once and charge a distinct tool follow-up',
  async () => {
    const { start, member, period, sample } = await prepare()
    const turn = await start()
    const token = turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!
    const sent: Record<string, unknown>[] = []
    const call = proxy((raw) => {
      sent.push(JSON.parse(raw))

      return sse(true, sent.length === 1 ? 'tool_calls' : 'length')
    })

    for (const override of [
      { model: 'other' },
      { max_tokens: 16001 },
      { n: 2 },
      { stream: false },
      { thinking: { type: 'enabled' } },
      { messages: [{ role: 'user', content: 'q'.repeat(128000) }] },
      { tools: Array(97).fill({}) },
    ]) {
      expect((await call(token, { ...body, ...override })).status).toBeGreaterThanOrEqual(400)
    }
    expect((await call(token, body, '/custom-openai/chat/completions')).status).toBe(403)
    expect((await call(token, body, '/managed/custom-openai/models')).status).toBe(404)
    expect(
      (await call(token, body, '/managed/other/managed/custom-openai/chat/completions')).status,
    ).toBe(404)
    expect(sent).toHaveLength(0)
    const results = await Promise.all([call(token), call(token)])

    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
    const reply = await results.find((r) => r.ok)!.text()

    expect(reply).toContain('Selesai ✓')
    expect(reply).toContain('[DONE]')
    expect(sent[0]).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 16000,
      thinking: { type: 'disabled' },
    })
    expect((await call(token, { ...body, stream_options: { include_usage: false } })).status).toBe(
      409,
    )
    expect(sent).toHaveLength(1)
    const followup = await call(token, {
      ...body,
      messages: [
        ...messages,
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c1', content: 'a,b' },
      ],
    })

    expect(await followup.text()).toContain('"finish_reason":"length"')
    expect(sent).toHaveLength(2)
    await turn.release()
    expect((await call(token)).status).toBeGreaterThanOrEqual(400)
    const activity = activitySchema.parse(await cloudActivity(member, period))
    const rows = activity.entries.filter((r) => r.unit === 'ai_nano_usd')

    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row).toMatchObject({
        source: 'chat',
        charged: 8472,
        usage: { cached: 12, uncached: 8, output: 5 },
        seconds: null,
      })
      expect(row.ref).toMatch(/^NG-[A-F0-9]{16}$/)
      expect(row.released).toBe(row.reserved - 8472)
      const lookup = row.ref!
      const result = await cloudTransaction((tx) => select(tx, { lookup }))

      expect(result).toMatchObject({
        teamId: member.teamId,
        match: member.userId,
        matchedRef: lookup,
      })
      expect(result.operationId).toBeTruthy()
      await expect(
        cloudTransaction((tx) => select(tx, { lookup, teamId: sample.contactId })),
      ).rejects.toThrow()
    }
    const ai = await cloudStore().buckets.findOne({ ...member, unit: 'ai_nano_usd' })

    expect(ai).toMatchObject({ held: 0, debited: 16944 })
    expect((await verifyBalance(ai!._id)).matches).toBe(true)
    expect((await cloudActivity({ ...member, userId: sample.contactId }, period)).entries).toEqual(
      [],
    )
  },
)

integration(
  'V14: loss of terminal usage or inconsistent totals stays pending without a retry',
  async () => {
    for (const complete of [true, false]) {
      const { start, member } = await prepare()
      const turn = await start()
      const token = turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!
      let sends = 0
      const call = proxy(() => {
        sends++

        return sse(complete, 'stop', 42)
      })
      const response = await call(token)

      await expect(response.text()).rejects.toThrow()
      expect((await call(token)).status).toBe(409)
      await turn.release()
      expect(sends).toBe(1)
      const hold = await cloudStore().holds.findOne({ ...member, unit: 'ai_nano_usd' })

      expect(hold?.state).toBe('pending')
      expect(hold?.charged).toBeUndefined()
      const summary = await cloudSummary(member)

      expect(summary.pendingSince).toBeTruthy()
      expect(summary.stoppedRun?.reason).toBe('usage_pending')
      expect((await cloudStore().runs.findOne(member))?.state).toBe('interrupted')
    }
  },
)

integration(
  'V14: a confirmed abort interrupts the supplier request and fences the old run',
  async () => {
    const { start, controller, member } = await prepare()
    const turn = await start()
    let aborted = false
    const call = proxy((_raw, signal) => {
      signal.addEventListener('abort', () => {
        aborted = true
      })
      controller.abort()
      signal.throwIfAborted()

      return sse()
    })

    expect((await call(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)).status).toBe(409)
    await turn.release(false)
    expect(aborted).toBe(true)
    expect((await cloudStore().holds.findOne({ ...member, unit: 'ai_nano_usd' }))?.state).toBe(
      'pending',
    )
  },
)

integration(
  'V9: two authenticated clients can review a free deferred offer, but only the current selection survives',
  async () => {
    const { app } = await import('@/index-app')
    const sample = await fund(await customer())
    const { teamId, userId } = sample
    const member = { teamId, userId }

    async function device() {
      const cookie = `${sessionCookie}=${await createUserSession(userId, { client: 'Cloud fixture' })}`

      return async (path: string, data?: unknown, key?: string) =>
        app.request(`/_workspace${path}`, {
          method: data ? 'POST' : 'GET',
          headers: {
            cookie,
            'x-ngertiin-client': 'workspace',
            'content-type': 'application/json',
            ...(key ? { 'Idempotency-Key': key } : {}),
          },
          ...(data ? { body: JSON.stringify(data) } : {}),
        })
    }
    const a = await device(),
      b = await device()
    const base = `/teams/${teamId}/cloud/`
    const query = `?teamId=${teamId}`
    const settings = async () =>
      (await (await b(`/agent/proactive${query}`)).json()) as {
        status: string
        chiefRevision: number
        chiefBotId: string
        dmChannelId: string
        managedOffer?: { selectionId: string }
      }
    const before = await settings()

    expect(before.status).toBe('setup')
    const details = async () => summarySchema.parse(await (await a(`${base}summary`)).json())
    const summary = await details()
    const { connectionId, version } = summary.offer!
    const managedOffer = { connectionId, version, revision: summary.revision }
    const introduction = `/agent/proactive/introduction${query}`
    const data = { managedOffer, expectedChiefRevision: before.chiefRevision }
    const saved = await Promise.all([a(introduction, data), b(introduction, data)])

    expect(saved.map((r) => r.status).sort((left, right) => left - right)).toEqual([200, 409])
    expect(await saved.find((r) => r.ok)!.json()).toEqual({ started: false })
    const after = await settings()

    expect(after.managedOffer).toMatchObject(managedOffer)
    expect(after.dmChannelId).toBe(before.dmChannelId)
    expect(await settings()).toEqual(after)
    expect(
      (await b(introduction, { ...data, expectedChiefRevision: before.chiefRevision + 1 })).status,
    ).toBe(409)
    expect((await a(introduction, { ...data, expectedSelectionId: randomUUID() })).status).toBe(409)
    const notice = { version, decisionRevision: 0, accepted: true, revision: summary.revision }
    const endpoint = `${base}ai-consent`
    const key = randomUUID()

    expect((await b(endpoint, { ...notice, version: 'f'.repeat(64) }, randomUUID())).status).toBe(
      409,
    )
    expect((await a(endpoint, notice)).ok).toBe(false)
    const accepted = await a(endpoint, notice, key)

    expect(accepted.status).toBe(200)
    expect(await (await b(endpoint, notice, key)).json()).toEqual(await accepted.json())
    expect((await details()).offer?.accepted).toBe(true)
    const post = `/agent/conversations/${after.dmChannelId}/channel-messages${query}`
    const authored = {
      text: 'Prepare my report.',
      id: randomUUID(),
      managedSelectionId: after.managedOffer!.selectionId,
    }
    const send = await a(post, authored)

    expect(send.status).toBe(202)
    const first = (await send.json()) as { operationId: string }
    const replay = await b(post, authored)

    expect(replay.status).toBe(202)
    expect(await replay.json()).toEqual(first)
    expect((await b(post, { ...authored, text: 'Changed.' })).status).toBe(409)
    const queued = await b(post, { ...authored, id: randomUUID(), text: 'One more report.' })

    expect(queued.status).toBe(202)
    const second = (await queued.json()) as { operationId: string }

    expect(second.operationId).not.toBe(first.operationId)
    expect((await details()).operations?.length).toBe(2)
    expect(await cloudStore().allocations.countDocuments({ ...member, live: true })).toBe(1)
    expect(await cloudStore().holds.countDocuments({ ...member, state: 'reserved' })).toBe(1)
    const cancel = (id: string) => b(`${base}operations/${id}/cancel`, {}, randomUUID())

    expect((await cancel(first.operationId)).ok).toBe(true)
    expect(await cloudStore().allocations.countDocuments({ ...member, live: true })).toBe(1)
    expect((await cancel(second.operationId)).ok).toBe(true)
    expect(await cloudStore().allocations.countDocuments({ ...member, live: true })).toBe(0)
    expect(await cloudStore().holds.countDocuments({ ...member, state: 'reserved' })).toBe(0)
    expect(
      (await agentConversations().findOne({ sessionId: after.chiefBotId }))?.runtimeId,
    ).toBeUndefined()
    expect((await settings()).managedOffer).toEqual(after.managedOffer)
    expect(await cloudStore().runs.countDocuments(member)).toBe(0)
    expect(await cloudStore().holds.countDocuments({ ...member, unit: 'ai_nano_usd' })).toBe(0)
    expect(
      (await agentConversations().findOne({ sessionId: after.dmChannelId }))?.messageCount,
    ).toBe(0)
  },
)

integration('V5: a Pi attachment preserves a held run while a picker write fences it', async () => {
  const { start, member, sessionId } = await prepare()
  const turn = await start()
  const token = turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!
  const call = proxy(() => sse())
  const report = { $set: { runtimeLabel: 'Private Computer' } }

  await updateConversationSettings({ sessionId }, report, {
    actorId: 'system',
    via: 'session_start',
  })
  expect(await (await call(token)).text()).toContain('[DONE]')
  await updateConversationSettings({ sessionId }, report, { actorId: member.userId, via: 'picker' })
  expect((await call(token, { ...body, messages: [...messages, ...messages] })).status).toBe(409)
  await turn.release(false)
})

integration(
  'V5: even a system report changing the selected model invalidates a held run',
  async () => {
    const { start, sessionId } = await prepare()
    const turn = await start()

    await updateConversationSettings(
      { sessionId },
      { $set: { initialSessionConfig: { model: 'different-model' } } },
      { actorId: 'system', via: 'runtime_reported' },
    )
    expect((await proxy(forbidden)(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)).status).toBe(409)
    await turn.release(false)
  },
)

integration(
  'V13: a private child Task inherits only the current owner and settings of its parent',
  async () => {
    const { start, sessionId, member, period } = await prepare()
    const parent = await agentConversations().findOne({ sessionId })
    const childId = randomUUID()
    const child = { ...parent!, sessionId: childId, parentSessionId: sessionId }

    Reflect.deleteProperty(child, '_id')
    Reflect.deleteProperty(child, 'providerConnectionId')
    await agentConversations().insertOne(child)
    const task = await start({ sessionId: childId })
    const token = task.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!
    let sends = 0
    const call = proxy(() => {
      sends++

      return sse()
    })

    expect(await (await call(token)).text()).toContain('[DONE]')
    await agentConversations().updateOne({ sessionId }, { $inc: { settingsRevision: 1 } })
    expect((await call(token, { ...body, messages: [...messages, ...messages] })).status).toBe(409)
    expect(sends).toBe(1)
    await task.release(false)
    const usage = await cloudActivity(member, period)

    expect(usage.entries.find((h) => h.unit === 'ai_nano_usd')?.source).toBe('task')
    await agentConversations().updateOne(
      { sessionId },
      { $set: { participantIds: [randomUUID()] } },
    )
    await expect(start({ sessionId: childId })).rejects.toThrow()
  },
)

integration(
  'V14: revoking consent during an open response aborts the stream and preserves an unresolved hold',
  async () => {
    const { start, member, decision } = await prepare()
    const turn = await start()
    let aborted = false
    const call = proxy((_raw, signal) => {
      signal.addEventListener('abort', () => {
        aborted = true
      })

      return new Response(new ReadableStream(), {
        headers: { 'Content-Type': 'text/event-stream' },
      })
    })
    const response = await call(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)

    expect(response.ok).toBe(true)
    await decideManagedNotice(member, randomUUID(), {
      ...decision,
      accepted: false,
      decisionRevision: 1,
    })
    await expect(response.text()).rejects.toThrow()
    expect(aborted).toBe(true)
    await turn.release(false)
    expect(await cloudStore().holds.findOne({ ...member, unit: 'ai_nano_usd' })).toMatchObject({
      state: 'pending',
    })
  },
  12000,
)

integration(
  'V4/V13: bound a tool follow-up by the run limit, distinct from the plan balance',
  async () => {
    const { start, member } = await prepare()
    const turn = await start()
    const token = turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!
    const claims = verifyLlmProxyToken(token)!
    const lease = { ...member, ...claims.managed!, runId: claims.runId }

    for (const output of [16000, 3333]) {
      const hold = await reserveCall(lease, randomUUID(), randomUUID(), {
        inputLimit: 128000,
        outputLimit: 16000,
        minimumOutput: 256,
      })

      expect(hold.outputLimit).toBe(output)
      const claim = { ...lease, holdId: hold._id }

      expect(await dispatchCall(claim)).toBe(true)
      const receipt = {
        reference: randomUUID(),
        actual: hold.amount,
        model,
        usage: { cached: 0, uncached: 128000, output },
        at: new Date(),
      }

      expect(await settleCall(claim, receipt)).toBe(hold.amount)
      expect(await settleCall(claim, receipt)).toBe(hold.amount)
      await expect(settleCall(claim, { ...receipt, model: 'other' })).rejects.toThrow()
    }
    let sends = 0
    const response = await proxy(() => {
      sends++

      return sse()
    })(token)

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: { code: 'run_limit_reached' } })
    expect(sends).toBe(0)
    await turn.release()
    const summary = summarySchema.parse(await cloudSummary(member))

    expect(summary.stoppedRun).toMatchObject({ reason: 'run_limit_reached', spent: 99999600 })
    expect(summary.stoppedRun?.ref).toMatch(/^NG-/)
    expect(summary.capabilities.aiFunded).toBe(true)
    expect(summary.meters.find((m) => m.unit === 'ai_nano_usd')?.held).toBe(0)
    const next = await start()

    expect((await cloudSummary(member)).stoppedRun).toBeNull()
    await next.release()
  },
)

integration(
  'V9/V13: an approved processor cannot silently change processing location',
  async () => {
    const { start, member, decision } = await prepare()
    const turn = await start()
    const profile = config.cloud.aiProvider!
    const previous = profile.location

    try {
      profile.location = 'Different test region'
      const changed = await cloudSummary(member)

      expect(changed.offer?.accepted).toBe(false)
      expect(changed.offer?.version).not.toBe(decision.version)
      await expect(
        decideManagedNotice(member, randomUUID(), {
          ...decision,
          decisionRevision: changed.offer!.decisionRevision,
        }),
      ).rejects.toThrow()
      const response = await proxy(() => sse())(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!)

      expect(response.status).toBeGreaterThanOrEqual(400)
      expect(await cloudStore().holds.countDocuments({ ...member, unit: 'ai_nano_usd' })).toBe(0)
      await turn.release(false)
      await expect(start()).rejects.toThrow()
    } finally {
      profile.location = previous
      await turn.release(false)
    }
  },
)

integration(
  'V15: verified overage belongs to the platform with an incident, never a negative balance',
  async () => {
    const { start, member } = await prepare()
    const turn = await start()
    const call = proxy(() => sse(true, 'length', 1020, 1000))
    const response = await call(turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!, {
      ...body,
      max_tokens: 10,
    })

    expect(await response.text()).toContain('[DONE]')
    await turn.release()
    const { holds, journal, events } = cloudStore()
    const hold = await holds.findOne({ ...member, unit: 'ai_nano_usd' })

    if (!hold?.receipt) throw new Error('Missing receipt')
    expect(hold.receipt.exceededLimit).toBe(true)
    expect(hold.receipt.actual).toBeGreaterThan(hold.amount)
    expect(hold.charged).toBe(hold.amount)
    expect(await journal.findOne({ operationId: hold.operationId, kind: 'loss' })).toMatchObject({
      amount: hold.receipt.actual - hold.amount,
    })
    expect(await events.countDocuments({ ...member, kind: 'incident' })).toBe(1)
    expect((await verifyBalance(hold.bucketId)).matches).toBe(true)
  },
)

integration('V14: stop intent fences the turn before native confirmation', async () => {
  const { start, member, sessionId } = await prepare()
  const turn = await start()
  const token = turn.adapterEnv.NGERTIIN_LLM_PROXY_TOKEN!
  const claims = verifyLlmProxyToken(token)!

  expect((await cloudSummary(member)).activeRun?.sessionId).toBe(sessionId)
  expect(await cancelRun(member, claims.runId)).toBe('stop_requested')
  const response = await proxy(() => sse())(token)

  expect(response.status).toBe(409)
  expect(await cloudStore().holds.countDocuments({ ...member, unit: 'ai_nano_usd' })).toBe(0)
  await turn.release(false)
  const summary = summarySchema.parse(await cloudSummary(member))

  expect(summary.activeRun).toBeNull()
  expect(summary.stoppedRun?.reason).toBe('stopping')
  await expect(start()).rejects.toThrow()
})
