// Run with a local development Mongo replica set. Only a newly generated database
// is used. All sign-in API calls below contain public metadata or opaque IDs.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { createFixture, openProbe } from './probe-website-fixture'
import { restartAfterDecision, checkStoppedDelivery } from './probe-website-recovery'

const loginUrl = 'https://127.0.0.1:19487/login'
const { close } = await openProbe(loginUrl)

const { agentTriggers } = await import('@/lib/agent/trigger-db')
const { setupWebsiteCredentialIndexes, requests, credentials, hash, devices } =
  await import('@/lib/website-credentials/store')
const { resumeWebsiteWork } = await import('@/lib/website-credentials/delivery')
const { recoverWebsiteAccess } = await import('@/lib/website-credentials/recovery')
const { stopWebsiteAccess } = await import('@/lib/website-credentials/cancel')
const { removeOwnerCredentials } = await import('@/lib/website-credentials/credentials')

try {
  await setupWebsiteCredentialIndexes()
  const fixture = await createFixture(loginUrl)
  const {
    user,
    teamId,
    token,
    other,
    vault,
    access,
    proof,
    sessionId,
    portable,
    stage,
    report,
    queue,
    client,
    sync,
    ask,
    next,
    signNgertiinToken,
    createUserSession,
  } = fixture
  const firstSync = await sync()

  assert.equal(firstSync.deviceId, hash(proof))
  assert.deepEqual((await client(vault, undefined, other)).credentials, [])
  await client(vault, undefined, signNgertiinToken(user.id, 600), 'GET', 403)
  await client(vault, undefined, 'invalid', 'GET', 401)
  await client(
    `${vault}/stage`,
    { ...stage, password: randomUUID(), username: randomUUID() },
    token,
    'POST',
    400,
  )
  await client(
    `${vault}/stage`,
    { ...stage, loginUrl: 'http://example.invalid/' },
    token,
    'POST',
    400,
  )
  await client(
    `${vault}/stage`,
    { ...stage, loginUrl: 'https://account@example.invalid/' },
    token,
    'POST',
    400,
  )
  const first = await next()

  assert.equal((await client(access)).requests[0].accounts.length, 0)
  assert.equal((await client(access, undefined, other)).requests.length, 0)
  const action = (id: string, tail: string) => `${access}/${id}/${tail}`

  await client(action(first._id, 'deny'), { revision: 1 }, other, 'POST', 409)
  for (const verb of ['resolve', 'snooze', 'answer']) {
    await client(
      `/agent/conversations/${sessionId}/decisions/${first._id}/${verb}`,
      {},
      token,
      'POST',
      404,
    )
  }
  const one = await client(`${vault}/stage`, stage)

  assert.equal((await client(vault)).credentials.length, 0)
  const commit = (item: unknown) => client(`${vault}/commit`, { proof, item })

  await commit(one)
  await commit(one)
  assert.equal((await client(access)).requests[0].status, 'pending')
  assert.equal((await sync()).grant, undefined)
  await client(action(first._id, 'deny'), { revision: 1 })
  assert.equal((await sync()).grant, undefined)
  assert.equal(queue().length, 1)
  await resumeWebsiteWork(first._id)
  assert.equal(queue().length, 1)
  await restartAfterDecision(first)
  console.log(
    'PASS private sessions, generic bypass refusal, stage/commit, no implicit approval, denial, deduplicated continuation',
  )
  const two = await client(`${vault}/stage`, {
    ...stage,
    maskedUsername: 'b•••',
    name: 'Second account',
  })

  await commit(two)
  const row = await next(true)

  assert.equal(row.privateChatId, fixture.chatId)
  assert.equal((await client(access)).requests[0].sessionId, fixture.chatId)
  const { agentConversations } = await import('@/lib/agent/db/shared')
  const chat = { sessionId: fixture.chatId }

  await agentConversations().updateOne(chat, { $set: { group: true } })
  assert.equal((await client(access)).requests.length, 0)
  await client(
    action(row._id, 'approve'),
    {
      revision: 1,
      credentialId: two.id,
      version: 1,
      credentialRevision: 1,
    },
    token,
    'POST',
    409,
  )
  await agentConversations().updateOne(chat, { $unset: { group: '' } })

  assert.equal((await client(access)).requests[0].accounts.length, 2)
  const selection = { revision: 1, credentialId: two.id, version: 1, credentialRevision: 1 }
  const approve = (id: string) => client(action(id, 'approve'), selection)
  const approvals = await Promise.allSettled([approve(row._id), approve(row._id)])

  assert.equal(approvals.filter((r) => r.status === 'fulfilled').length, 1)
  const { grant } = await sync()
  const claim = { proof, contextId: grant.contextId, document: grant.document }

  await client(action(row._id, 'claim'), { ...claim, proof: randomUUID() }, token, 'POST', 409)
  await client(action(row._id, 'claim'), { ...claim, document: hash('other') }, token, 'POST', 409)
  const claimed = await client(action(row._id, 'claim'), claim)

  assert.deepEqual(claimed.item, two)
  await client(action(row._id, 'claim'), claim, token, 'POST', 409)
  assert.equal((await sync()).grant, undefined)
  const op = { operationId: claimed.operationId, proof }

  await client(action(row._id, 'check'), op)
  const receipt = { ...op, result: { status: 'completed', report } }

  await client(
    action(row._id, 'receipt'),
    { ...op, result: { ...receipt.result, extra: randomUUID() } },
    token,
    'POST',
    400,
  )
  await client(action(row._id, 'receipt'), receipt)
  await client(action(row._id, 'receipt'), receipt)
  assert.equal(queue().length, 2)
  assert.ok(queue()[1]?.renderedText.includes('18 days present'))
  assert.deepEqual(queue()[1]?.websiteReply, { requestId: row._id, channelId: fixture.chatId })
  console.log('PASS one-call DM request, private audience enforcement and bound reply')
  assert.ok(!JSON.stringify(queue()).includes(proof))
  assert.equal((await client(access)).requests.length, 0)
  console.log(
    'PASS multiple accounts, concurrent approval, one grant, one claim, bounded receipt, typed private result',
  )
  const missing = await next()

  await approve(missing._id)
  await sync({ inspected: [{ ...two, present: false }] })
  assert.equal((await requests().findOne({ _id: missing._id }))?.status, 'cancelled')
  await sync({ inspected: [{ ...two, present: true }] })
  selection.credentialRevision = 2
  const stale = await next()

  await approve(stale._id)
  const rotated = await client(`${vault}/stage`, { ...stage, id: two.id, revision: 2 })

  assert.equal((await sync()).grant, undefined)
  await commit(rotated)
  assert.equal(rotated.version, 2)
  assert.deepEqual((await sync()).cleanup, [two])
  await sync({ removed: [two] })
  selection.version = 2
  selection.credentialRevision = 3
  const expired = await next()

  await requests().updateOne({ _id: expired._id }, { $set: { expiresAt: new Date(0) } })
  await client(action(expired._id, 'approve'), selection, token, 'POST', 409)
  await recoverWebsiteAccess()
  assert.equal((await requests().findOne({ _id: expired._id }))?.status, 'expired')
  const stopped = await next()

  await approve(stopped._id)
  await stopWebsiteAccess({ userId: user.id, runId: stopped.runId })
  assert.equal((await sync()).grant, undefined)
  const moved = await next()

  await approve(moved._id)
  await sync({ portal: { loginUrl, document: hash('changed') } })
  assert.equal((await requests().findOne({ _id: moved._id }))?.status, 'cancelled')
  await sync()
  console.log('PASS missing item, rotation, expiration, stop, live document invalidation')
  const triggerId = new ObjectId()

  await agentTriggers().insertOne({
    _id: triggerId,
    userId: user.id,
    teamId,
    targetSessionId: sessionId,
    enabled: true,
    triggerType: 'cron',
    configRevision: 1,
  } as never)
  const routine = () => ask({ id: triggerId.toHexString(), fireId: randomUUID() })
  const occurrence = await routine()

  assert.ok(occurrence.row?.routine)
  assert.deepEqual((await routine()).response, { status: 'overlap' })
  await agentTriggers().updateOne({ _id: triggerId }, { $set: { enabled: false } })
  await recoverWebsiteAccess()
  assert.equal((await requests().findOne({ _id: occurrence.row._id }))?.status, 'cancelled')
  const uncertain = await next()

  await approve(uncertain._id)
  const delivery = await client(action(uncertain._id, 'claim'), {
    proof,
    contextId: uncertain.contextId,
    document: uncertain.document,
  })

  await requests().updateOne(
    { _id: uncertain._id },
    { $set: { expiresAt: new Date(Date.now() - 1000) } },
  )
  await recoverWebsiteAccess()
  assert.equal((await requests().findOne({ _id: uncertain._id }))?.stopRequestedAt, undefined)
  await requests().updateOne({ _id: uncertain._id }, { $set: { expiresAt: new Date(0) } })
  await recoverWebsiteAccess()
  const retry = await sync()

  assert.equal(retry.grant, undefined)
  assert.equal(retry.outstanding[0].operationId, delivery.operationId)
  const resumed = queue().length

  assert.ok((await requests().findOne({ _id: uncertain._id }))?.resumedAt)
  await recoverWebsiteAccess()
  assert.equal(queue().length, resumed)
  await client(action(uncertain._id, 'receipt'), { ...receipt, operationId: delivery.operationId })
  assert.equal(queue().length, resumed)
  assert.equal((await requests().findOne({ _id: uncertain._id }))?.status, 'completed')
  const events = (await client(`${vault}/activity/export`)).events

  assert.ok(events.find((entry: { action: string }) => entry.action === 'reconciled'))
  for (const value of [
    proof,
    loginUrl,
    stage.name,
    stage.maskedUsername,
    'presentDays',
    'Retrieve the current',
  ])
    assert.ok(!JSON.stringify(events).includes(value))
  assert.deepEqual((await client(`${vault}/activity/export`, undefined, other)).events, [])
  console.log(
    'PASS overlapping Routine, revoked Routine, recovery without replay, redacted owner-only export',
  )
  await checkStoppedDelivery(fixture, approve)
  const switched = await next()

  await approve(switched._id)
  const replacement = await createUserSession(user.id)

  await client(
    action(switched._id, 'claim'),
    { proof, contextId: switched.contextId, document: switched.document },
    replacement,
    'POST',
    409,
  )
  await client(`${vault}/sync`, portable, replacement)
  assert.equal((await requests().findOne({ _id: switched._id }))?.status, 'cancelled')
  assert.equal((await sync()).grant, undefined)
  console.log('PASS old session cannot authorize a fresh device session')
  const rollback = await next()

  await approve(rollback._id)
  delete process.env.NGERTIIN_PROTECTED_REPORT_URL
  await recoverWebsiteAccess()
  assert.equal((await requests().findOne({ _id: rollback._id }))?.status, 'cancelled')
  assert.equal((await sync()).grant, undefined)
  assert.equal((await client(vault)).credentials.length, 2)
  await devices().updateMany({}, { $set: { lastSeen: new Date(0) } })
  await client(`${vault}/${one.id}/disable`, { revision: 1 })
  await client(`${vault}/${one.id}/enable`, { revision: 2 })
  await client(`${vault}/${one.id}`, { revision: 3 }, token, 'DELETE')
  const pending = (await client(vault)).credentials.find((c: { id: string }) => c.id === one.id)

  assert.equal(pending.cleanupPending, true)
  assert.deepEqual((await sync()).cleanup, [one])
  await sync({ removed: [one] })
  assert.equal(await credentials().countDocuments({ _id: one.id }), 0)
  await removeOwnerCredentials(user.id)
  assert.deepEqual((await sync()).cleanup, [rotated])
  await sync({ removed: [rotated] })
  assert.equal(await credentials().countDocuments({}), 0)
  console.log(
    'PASS rollback, disable/enable, offline deletion, account revocation, cleanup acknowledgement',
  )
} finally {
  await close()
}
