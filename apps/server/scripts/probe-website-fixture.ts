import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

export async function openProbe(loginUrl: string) {
  const name = `ngertiin_website_probe_${randomUUID().replaceAll('-', '')}`
  const uri = new URL(process.env.MONGODB_URI ?? '')

  assert.equal(uri.protocol, 'mongodb:')
  assert.ok(['localhost', '127.0.0.1'].includes(uri.hostname))
  assert.notEqual(process.env.NODE_ENV, 'production')

  Object.assign(process.env, {
    MONGODB_DB: name,
    ATLAS_REDIS_ENABLED: 'false',
    NODE_ENV: 'development',
    OTEL_ENABLED: 'false',
    POSTHOG_ENABLED: 'false',
    NGERTIIN_PROTECTED_REPORT_URL: loginUrl,
    NGERTIIN_JWT_SECRET: randomUUID() + randomUUID(),
  })
  const { connectDb, closeDb } = await import('@/lib/db')
  const database = await connectDb()

  assert.equal(database.databaseName, name)

  return {
    database,
    close: async () => {
      if (database.databaseName === name) await database.dropDatabase()
      await closeDb()
    },
  }
}

// Load application code only after selecting a disposable local database.
export async function createFixture(loginUrl: string) {
  const { signInWithVerifiedEmail, signNgertiinToken } = await import('@/lib/identity/auth')
  const { createTeamForUser } = await import('@/lib/identity/team-enrollment')
  const { createUserSession } = await import('@/lib/identity/sessions')
  const { teams } = await import('@/lib/identity/shared')
  const { agentRuns } = await import('@/lib/agent/run-activity')
  const { agentConversations } = await import('@/lib/agent/db/shared')
  const { localQueues, pendingKey } = await import('@/lib/agent/pending-message-store')
  const { ngertiinToolsMcp } = await import('@/lib/claude-code-preview/ngertiin-tools-mcp')
  const { websiteSignInModule } =
    await import('@/lib/claude-code-preview/preview-tools/website-sign-in')
  const { requests, hash } = await import('@/lib/website-credentials/store')
  const { app } = await import('@/index-app')

  const user = await signInWithVerifiedEmail('owner@example.invalid', { operator: true })
  const admin = await signInWithVerifiedEmail('admin@example.invalid', { operator: true })
  const { id: teamId } = await createTeamForUser(user.id, 'Website isolation probe')

  await teams().updateOne(
    { _id: new ObjectId(teamId) },
    {
      $push: {
        members: { userId: new ObjectId(admin.id), role: 'ADMINISTRATOR', joinedAt: new Date() },
      },
    },
  )
  const token = await createUserSession(user.id)
  const other = await createUserSession(admin.id)
  const root = `/teams/${teamId}`
  const sessionId = randomUUID()
  const vault = '/website-credentials'
  const access = '/credential-access'
  const proof = randomUUID()
  const portable = { state: 'ready', proof, portal: { loginUrl, document: hash('clean-form') } }
  const stage = { proof, loginUrl, name: 'Test portal', maskedUsername: 'a•••' }
  const now = new Date()
  const report = { year: 2026, month: 12, presentDays: 18, absentDays: 2 }
  const queue = () => localQueues.get(pendingKey(user.id, sessionId)) ?? []
  const client = async (
    path: string,
    body?: unknown,
    login = token,
    method = body === undefined ? 'GET' : 'POST',
    expected = 200,
  ) => {
    const res = await app.request(`/_workspace${path.startsWith('/agent/') ? '' : root}${path}`, {
      method,
      headers: {
        'x-ngertiin-client': 'workspace',
        cookie: `ngertiin_session=${login}`,
        'content-type': 'application/json',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

    if (res.status !== expected)
      throw new Error(`${method} ${path} expected ${expected} received ${res.status}`)

    return res.json() as Promise<any>
  }
  const sync = (extra: Record<string, unknown> = {}) =>
    client(`${vault}/sync`, { ...portable, ...extra })

  await agentConversations().insertOne({
    userId: user.id,
    teamId,
    sessionId,
    title: 'Attendance',
    avatar: 'sample',
    runtimeId: 'remote',
    runtimeMigration: { toRuntimeId: 'remote', movedAt: now, movedBy: user.id },
    firstMessage: 'Get my attendance report',
    messageCount: 1,
    createdAt: now,
    lastActiveAt: now,
    generalAccess: 'none',
  })
  const chatId = randomUUID()
  await agentConversations().insertOne({
    userId: user.id,
    teamId,
    sessionId: chatId,
    kind: 'channel',
    agentSessionIds: [sessionId],
    generalAccess: 'none',
    title: 'Private chat',
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
  })
  const ask = async (routine?: { id: string; fireId: string }, dm = false) => {
    const streamId = randomUUID(),
      turnKey = randomUUID()
    const audience = dm ? { activeChannelId: chatId } : {}
    const ctx = {
      userId: user.id,
      teamId,
      sessionId,
      streamId,
      turnKey,
      locale: 'en-US',
      ...audience,
    } as const

    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          'metadata.source': 'app',
          ...(routine ? { 'metadata.trigger': routine } : {}),
          claudeCodePreviewContext: {
            activeTurnMessageId: randomUUID(),
            activeTurnKey: turnKey,
            activeTurnStreamId: streamId,
            activeTurnKind: 'ordinary',
            ...audience,
            ...(routine || dm ? { activeTurnOrigin: 'trigger' } : {}),
          },
        },
      },
    )
    const runKey = `${user.id}:${streamId}`
    const abortController = new AbortController()

    agentRuns.set(runKey, { ...ctx, abortController, done: false, createdAt: Date.now() } as never)
    try {
      const { tools, surface } = await ngertiinToolsMcp(ctx)
      const sign = tools.website_sign_in

      assert.ok(sign)
      assert.equal(
        surface.toolDefinitions.filter(
          (tool) => (tool as { name: string }).name === 'website_sign_in',
        ).length,
        1,
      )
      assert.equal(
        (await websiteSignInModule({ ...ctx, sharedChannel: true })).definitions.length,
        0,
      )
      assert.equal(
        (await websiteSignInModule({ ...ctx, conversationOwnerUserId: admin.id })).definitions
          .length,
        0,
      )
      const open = (await sign({ action: 'open', label: 'Check the protected report context' }))
        .structuredContent as { tab: string }

      assert.deepEqual(Object.keys(open), ['tab'])
      const input = {
        action: 'request',
        tab: open.tab,
        purpose: 'Retrieve the current attendance report.',
      }
      const invoke = async (args: object) => (await sign(args)).structuredContent

      assert.deepEqual(await invoke({ ...input, credentialId: randomUUID() }), {
        status: 'unavailable',
      })
      assert.deepEqual(await invoke({ ...input, tab: hash('wrong-context') }), {
        status: 'unavailable',
      })
      const direct = { purpose: input.purpose }

      assert.deepEqual(await invoke({ ...direct, loginUrl }), { status: 'unavailable' })
      assert.deepEqual(await invoke({ ...direct, tab: open.tab }), { status: 'unavailable' })
      assert.equal(
        (await websiteSignInModule({ ...ctx, activeChannelId: randomUUID() })).definitions.length,
        0,
      )
      const response = await invoke(dm ? direct : input)

      assert.deepEqual(await invoke(direct), response)

      assert.deepEqual(await invoke(input), response)

      abortController.abort()
      assert.deepEqual(await invoke(input), { status: 'unavailable' })

      return { response, row: await requests().findOne({ runId: streamId }) }
    } finally {
      agentRuns.delete(runKey)
    }
  }
  const next = async (dm = false) => {
    const { response, row } = await ask(undefined, dm)

    assert.deepEqual(response, { status: 'waiting' })
    assert.ok(row)

    return row
  }

  return {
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
    chatId,
    client,
    sync,
    ask,
    next,
    signNgertiinToken,
    createUserSession,
  }
}
