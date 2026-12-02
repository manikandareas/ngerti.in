// Run from apps/server with its tsconfig and --no-env-file. Uses only a disposable local database.
import assert from 'node:assert/strict'
import parameters from './window-parameters.json'
import { mkdir, writeFile } from 'node:fs/promises'
import { ObjectId } from '../apps/server/node_modules/mongodb'
import { resolve } from 'node:path'
import { Hono } from '../apps/server/node_modules/hono'

const uri = process.env.MONGODB_URI ?? ''
assert.match(uri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/?$/)
assert.match(process.env.MONGODB_DB ?? '', /^ngertiin_benchmark_[a-z0-9_]+$/)

const { connectDb, closeDb } = await import('../apps/server/src/lib/db')
const { users } = await import('../apps/server/src/lib/identity/shared')
const { createUserSession } = await import('../apps/server/src/lib/identity/sessions')
const { agentConversations, agentMessages } = await import('../apps/server/src/lib/agent/db/shared')
const { errorHandler } = await import('../apps/server/src/lib/errors')
await import('../apps/server/src/routes/agent/routes-conversations')
const { agent } = await import('../apps/server/src/routes/agent/router')
const database = await connectDb()
assert.equal(
  (await database.listCollections().toArray()).length,
  0,
  'Benchmark requires a fresh database',
)
agent.onError(errorHandler)
const app = new Hono().route('/agent', agent).onError(errorHandler)
const uiDist = process.env.BENCHMARK_REAL_UI === '1' && process.env.BENCHMARK_DIST
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname
    if (uiDist && !path.startsWith('/agent/')) {
      const file = resolve(uiDist, '.' + (path === '/' ? '/index.html' : path))
      if (!file.startsWith(resolve(uiDist) + '/')) return new Response(null, { status: 404 })
      const body = Bun.file(file)
      if (await body.exists()) return new Response(body)
      return new Response(null, { status: 404 })
    }
    return app.fetch(request)
  },
})
const now = new Date()
const sessionId = 'benchmark-window'
const count = parameters.messageCount
const received = []
try {
  const owner = new ObjectId()
  const outsider = new ObjectId()
  await users().insertMany(
    [owner, outsider].map((_id, i) => ({
      _id,
      email: `benchmark-${i}@example.invalid`,
      username: `bench${i}`,
      name: `Benchmark ${i}`,
      avatarURL: '',
      language: 'en',
      createdAt: now,
      updatedAt: now,
    })),
  )
  const token = await createUserSession(owner.toHexString())
  const otherToken = await createUserSession(outsider.toHexString())
  const userId = owner.toHexString()
  await agentConversations().insertOne({
    sessionId,
    userId,
    title: 'Window benchmark',
    firstMessage: 'message 0',
    messageCount: count,
    createdAt: now,
    lastActiveAt: now,
    transcriptUpdatedAt: now,
  } as never)
  const row = (index: number, size = parameters.messageTextBytes) => ({
    sessionId,
    userId,
    messageId: `message-${index}`,
    index,
    role: index % 2 ? ('assistant' as const) : ('user' as const),
    parts: [{ type: 'text', text: `${index}:` + 'x'.repeat(size) }],
    createdAt: now,
    updatedAt: now,
  })
  await agentMessages().insertMany(Array.from({ length: count }, (_, i) => row(i)))
  await agentMessages().createIndex({ sessionId: 1, userId: 1, index: 1 })
  const request = async (label: string, query: string, key = token, path = '') => {
    const started = performance.now()
    const res = await fetch(`${server.url}agent/conversations/${sessionId}${path}?${query}`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    const raw = await res.text()
    console.log(label, res.status, raw.length)
    const detail = JSON.parse(raw)
    received.push({
      label,
      status: res.status,
      responseBytes: Buffer.byteLength(raw),
      totalMs: Math.round((performance.now() - started) * 10) / 10,
      returnedMessages: detail.messages?.length,
      reused: detail.messageWindow?.reused,
      firstIndex: detail.messagesFirstIndex ?? detail.firstIndex,
    })
    return { detail, status: res.status }
  }
  const base = 'tail=200&runtimeState=omit'
  const tokenFor = (detail: any) =>
    encodeURIComponent([detail.messageWindow.baseIndex, ...detail.messageWindow.hashes].join(':'))
  const baseline = await request('baseline-full', base)
  assert.equal(baseline.status, 200)
  assert.equal(baseline.detail.messages.length, count)
  const cold = await request('cold-window', base + '&window=1')
  assert.equal(cold.status, 200)
  assert.deepEqual(cold.detail.messages, baseline.detail.messages)
  const known = tokenFor(cold.detail)
  const warm = await request('unchanged', base + '&window=1&knownMessages=' + known)
  assert.equal(warm.detail.messageWindow.reused, count)
  assert.equal(warm.detail.messages.length, 0)
  const repeated = []
  for (let round = 0; round < parameters.requestRounds; round++) {
    await request('repeated-full', base)
    const full = received.at(-1)!
    await request('repeated-delta', base + '&window=1&knownMessages=' + known)
    repeated.push({
      fullMs: full.totalMs,
      fullBytes: full.responseBytes,
      deltaMs: received.at(-1)!.totalMs,
      deltaBytes: received.at(-1)!.responseBytes,
    })
  }
  await agentMessages().insertOne(row(count))
  await agentConversations().updateOne(
    { sessionId },
    { $set: { messageCount: count + 1, transcriptUpdatedAt: new Date() } },
  )
  const appended = await request('append-and-shift', base + '&window=1&knownMessages=' + known)
  assert.equal(appended.detail.messageWindow.baseIndex, 1)
  assert.equal(appended.detail.messageWindow.reused, count - 1)
  assert.equal(appended.detail.messages[0].id, 'message-200')
  await agentMessages().updateOne(
    { sessionId, index: 100 },
    { $set: { parts: [{ type: 'text', text: 'edited' }] } },
  )
  const edited = await request('edit-middle', base + '&window=1&knownMessages=' + known)
  assert.equal(edited.detail.messageWindow.reused, 99)
  assert.equal(edited.detail.messages[0].parts[0].text, 'edited')
  await agentMessages().deleteOne({ sessionId, index: count })
  await agentConversations().updateOne(
    { sessionId },
    { $set: { messageCount: count, transcriptUpdatedAt: new Date() } },
  )
  const retracted = await request('retraction', base + '&window=1&knownMessages=' + known)
  assert.equal(retracted.detail.messageWindow.baseIndex, 0)
  assert.equal(retracted.detail.messageWindow.reused, 100)
  assert.equal(retracted.detail.messageWindow.hashes.length, count)
  await agentMessages().insertOne(row(count))
  const rejected = await request(
    'different-account',
    base + '&window=1&knownMessages=' + known,
    otherToken,
  )
  assert.equal(rejected.status, 404)
  assert.equal(rejected.detail.messages, undefined)
  await agentMessages().insertMany(
    Array.from({ length: parameters.heavyMessageCount }, (_, i) =>
      row(count + 1 + i, parameters.heavyMessageTextBytes),
    ),
  )
  await agentConversations().updateOne(
    { sessionId },
    { $set: { messageCount: count + 1 + parameters.heavyMessageCount } },
  )
  const bounded = await request('heavy-tail', base + '&window=1')
  assert.ok(
    bounded.detail.messages.length > 0 &&
      bounded.detail.messages.length < parameters.heavyMessageCount,
  )
  assert.ok(received.at(-1)!.responseBytes < 2.1 * 1024 * 1024)
  const earlier = await request(
    'earlier-page',
    'before=' + bounded.detail.messagesFirstIndex + '&limit=200&window=1',
    token,
    '/messages',
  )
  assert.equal(earlier.status, 200)
  assert.ok(earlier.detail.firstIndex < bounded.detail.messagesFirstIndex)
  assert.ok(received.at(-1)!.responseBytes < 2.1 * 1024 * 1024)
  const report = {
    scope:
      'Real Hono routes, authentication sessions, MongoDB; synthetic data in disposable database; no runtime or provider',
    count,
    parameters,
    repeated,
    timestamp: new Date().toISOString(),
    cases: received,
  }
  if (uiDist) {
    for (let bot = 0; bot < 2; bot++) {
      const id = 'bot-' + bot
      const total = count + 30
      await agentConversations().insertOne({
        sessionId: id,
        userId,
        kind: 'channel',
        title: 'Bot ' + bot,
        firstMessage: 'Project update',
        messageCount: total,
        createdAt: now,
        lastActiveAt: now,
        transcriptUpdatedAt: now,
      } as never)
      await agentMessages().insertMany(
        Array.from({ length: total }, (_, index) => ({
          ...row(index, 128),
          sessionId: id,
          messageId: id + '-message-' + index,
          metadata: {
            version: 1,
            source: 'ngertiin',
            sender: { type: 'user', id: userId, displayName: 'Benchmark' },
            sentAt: now.toISOString(),
          },
        })) as never,
      )
    }
    const child = Bun.spawn(['node', new URL('./real-api-browser.mjs', import.meta.url).pathname], {
      env: {
        ...process.env,
        BENCHMARK_API_ORIGIN: server.url.toString(),
        BENCHMARK_API_SESSION: token,
      },
      stdout: 'inherit',
      stderr: 'inherit',
    })
    assert.equal(await child.exited, 0, 'Real API browser verification')
  }
  console.log(JSON.stringify(report, null, 2))
  await mkdir(new URL('./results/', import.meta.url), { recursive: true })
  await writeFile(
    new URL('./results/api-window.json', import.meta.url),
    JSON.stringify(report, null, 2) + '\n',
  )
} finally {
  server.stop(true)
  await database.dropDatabase()
  await closeDb()
}
