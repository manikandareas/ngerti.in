import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import type { createFixture } from './probe-website-fixture'
import type { Access } from '@/lib/website-credentials/store'

async function recoverInFreshProcess() {
  const name = process.env.MONGODB_DB ?? ''
  const url = new URL(process.env.MONGODB_URI ?? '')

  assert.match(name, /^ngertiin_website_probe_[a-f0-9]{32}$/)
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
  assert.equal(url.protocol, 'mongodb:')
  assert.equal(process.env.NODE_ENV, 'development')
  assert.equal(process.env.ATLAS_REDIS_ENABLED, 'false')
  const { connectDb, closeDb } = await import('@/lib/db')
  const database = await connectDb()

  try {
    assert.equal(database.databaseName, name)
    const { requests } = await import('@/lib/website-credentials/store')
    const { recoverWebsiteAccess } = await import('@/lib/website-credentials/recovery')
    const { continuationId } = await import('@/lib/website-credentials/work')
    const { localQueues, pendingKey } = await import('@/lib/agent/pending-message-store')
    const { agentMessages } = await import('@/lib/agent/db/shared')
    const row = await requests().findOne({ status: 'denied' })

    assert.ok(row)
    const { userId, sessionId } = row
    const entries = () => localQueues.get(pendingKey(userId, sessionId)) ?? []
    const retry = () => requests().updateOne({ _id: row._id }, { $set: { wakeAfter: new Date(0) } })

    assert.equal(entries().length, 0)
    await Promise.all([recoverWebsiteAccess(), recoverWebsiteAccess()])
    const messageId = continuationId(row)

    assert.deepEqual(
      entries().map((m) => m.id),
      [messageId],
    )
    await retry()
    await recoverWebsiteAccess()
    assert.equal(entries().length, 1)
    const now = new Date()

    await agentMessages().insertOne({
      sessionId,
      userId,
      messageId,
      role: 'user',
      index: 0,
      parts: [],
      createdAt: now,
      updatedAt: now,
    })
    localQueues.clear()
    await retry()
    await recoverWebsiteAccess()
    assert.equal(entries().length, 0)
    assert.equal((await requests().findOne({ _id: row._id }))?.wakeAfter, undefined)
  } finally {
    await closeDb()
  }
}

export async function restartAfterDecision(row: Access) {
  const { requests } = await import('@/lib/website-credentials/store')
  const result = await requests().updateOne(
    { _id: row._id, wakeAfter: { $exists: true }, resumedAt: { $exists: true } },
    { $set: { wakeAfter: new Date(0) } },
  )

  assert.equal(result.matchedCount, 1)
  const child = Bun.spawn([process.execPath, '--no-env-file', import.meta.path], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'development',
      MONGODB_DB: process.env.MONGODB_DB,
      MONGODB_URI: process.env.MONGODB_URI,
      NGERTIIN_JWT_SECRET: randomUUID() + randomUUID(),
      NGERTIIN_PROTECTED_REPORT_URL: process.env.NGERTIIN_PROTECTED_REPORT_URL,
      ATLAS_REDIS_ENABLED: 'false',
      OTEL_ENABLED: 'false',
      POSTHOG_ENABLED: 'false',
    },
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  })

  assert.equal(await child.exited, 0)
  console.log('PASS fresh-process delivery, competing recovery, durable transcript acknowledgment')
}

if (import.meta.main) await recoverInFreshProcess()

export async function checkStoppedDelivery(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  approve: (id: string) => Promise<unknown>,
) {
  const { requests } = await import('@/lib/website-credentials/store')
  const { stopWebsiteAccess } = await import('@/lib/website-credentials/cancel')
  const { agentConversations } = await import('@/lib/agent/db/shared')
  const { outcomeNotice } = await import('@/lib/website-credentials/delivery')
  const { queue, access, client, next, proof, report, token, sessionId } = fixture
  const existing = queue().length

  for (const change of ['stop', 'rebind', 'revoked'] as const) {
    const row = await next()
    const route = `${access}/${row._id}`

    await approve(row._id)
    const { operationId } = await client(`${route}/claim`, {
      contextId: row.contextId,
      document: row.document,
      proof,
    })
    const check = { operationId, proof }

    assert.equal((await client(`${route}/check`, check)).valid, true)
    if (change === 'stop') {
      await client(`${route}/cancel`, { revision: 3 })
      const stopping = await requests().findOne({ _id: row._id })

      assert.equal(stopping?.status, 'executing')
      assert.ok(stopping.stopRequestedAt)
    } else if (change === 'rebind') {
      await agentConversations().updateOne({ sessionId }, { $set: { runtimeId: 'replaced' } })
    } else {
      await stopWebsiteAccess({ userId: row.userId, runId: row.runId })
    }
    await client(`${route}/check`, check, token, 'POST', 409)
    const receipt = { ...check, result: { status: 'completed', report } }

    await client(`${route}/receipt`, receipt)
    const finished = await requests().findOne({ _id: row._id })

    assert.equal(finished?.status, 'completed')
    assert.ok(finished.stopRequestedAt)
    assert.equal(finished.report, undefined)
    assert.equal(finished.wakeAfter, undefined)
    assert.equal(queue().length, existing)
    assert.ok(!outcomeNotice({ ...finished, report }, false).includes('days present'))
    if (change === 'rebind')
      await agentConversations().updateOne({ sessionId }, { $set: { runtimeId: 'remote' } })
  }
  const queued = await next()

  await client(`${access}/${queued._id}/deny`, { revision: 1 })
  assert.equal(queue().length, existing + 1)
  await stopWebsiteAccess({ userId: queued.userId, runId: queued.runId })
  assert.equal(queue().length, existing)
  assert.equal((await requests().findOne({ _id: queued._id }))?.wakeAfter, undefined)
  console.log(
    'PASS stop intent, revoked bindings, late success withheld, queued delivery withdrawn',
  )
  await checkRevocationAndExpiry(fixture, approve)
}

async function checkRevocationAndExpiry(
  fixture: Awaited<ReturnType<typeof createFixture>>,
  approve: (id: string) => Promise<unknown>,
) {
  const {
    user,
    createUserSession,
    client,
    vault,
    access,
    portable,
    sync,
    next,
    stage,
    proof,
    token,
  } = fixture
  const { hash, requests, credentials } = await import('@/lib/website-credentials/store')
  const { findLiveSession, revokeUserSession } = await import('@/lib/identity/sessions')
  const { recoverWebsiteAccess } = await import('@/lib/website-credentials/recovery')
  const temporary = await createUserSession(user.id)
  const session = await findLiveSession(temporary)

  assert.ok(session)
  await client(`${vault}/sync`, portable, temporary)
  const row = await next()

  await approve(row._id)
  const id = session._id.toHexString()

  assert.equal(row.deviceSession, hash(id))
  assert.ok(await revokeUserSession(user.id, id))
  await client(
    `${access}/${row._id}/claim`,
    { proof, contextId: row.contextId, document: row.document },
    temporary,
    'POST',
    401,
  )
  await recoverWebsiteAccess()
  assert.equal((await requests().findOne({ _id: row._id }))?.status, 'cancelled')
  await sync()
  const orphan = await client(`${vault}/stage`, { ...stage, maskedUsername: '***' })

  await credentials().updateOne({ _id: orphan.id }, { $set: { 'pending.expiresAt': new Date(0) } })
  await recoverWebsiteAccess()
  await client(`${vault}/commit`, { proof, item: orphan }, token, 'POST', 409)
  assert.deepEqual((await sync()).cleanup, [orphan])
  await sync({ removed: [orphan] })
  assert.equal(await credentials().countDocuments({ _id: orphan.id }), 0)
  console.log('PASS revoked device session, expired write refusal, isolated orphan cleanup')
}
