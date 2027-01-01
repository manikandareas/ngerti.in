// Run with bun --no-env-file scripts/cron.ts and a local Docker daemon
// with redis:7.4-alpine already present. NGERTIIN_TEST_MONGOD selects an
// existing local executable instead of the desktop fixture's pinned archive.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { disposableDatabase, stopChild, until } from '../../desktop/scripts/installed-fixture'

async function fixture() {
  const docker = (...args: string[]) => {
    const child = Bun.spawnSync(['docker', ...args], { stdout: 'pipe', stderr: 'inherit' })
    assert.equal(child.exitCode, 0, 'Local Docker command failed')
    return child.stdout.toString().trim()
  }
  const host = docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
  assert(host.startsWith('unix:///'), 'Use a local Docker context')
  const local = (...args: string[]) => docker('--host', host, ...args)
  const folder = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-cron-'))
  const owned: Bun.Subprocess[] = []
  let container: string | undefined
  const interrupted = Promise.withResolvers<void>()
  const stop = () => interrupted.resolve()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    const { server, env } = await disposableDatabase(folder, owned)
    container = local(
      'run',
      '--pull=never',
      '--rm',
      '-d',
      '--name',
      'rune-cron-' + randomUUID(),
      '-p',
      '127.0.0.1::6379',
      'redis:7.4-alpine',
      'redis-server',
      '--save',
      '',
      '--appendonly',
      'no',
    )
    assert.match(container, /^[0-9a-f]{64}$/)
    const port = local('port', container, '6379/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]
    assert(port)
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '--tsconfig-override',
        join(server, 'tsconfig.json'),
        import.meta.path,
        '--worker',
      ],
      {
        cwd: server,
        env: {
          ...env,
          NODE_ENV: 'development',
          NGERTIIN_LOCAL_STACK: 'true',
          NGERTIIN_JWT_SECRET: randomBytes(32).toString('hex'),
          LINODE_BYOK_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
          DATABASE_CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
          DATABASE_CREDENTIAL_ENCRYPTION_KEY_ID: 'local-dev-v1',
          NGERTIIN_AUTH_BASE_URL: 'https://127.0.0.1',
          NGERTIIN_PUBLIC_BACKEND_URL: 'https://127.0.0.1',
          ATLAS_REDIS_ENABLED: 'true',
          ATLAS_REDIS_HOST: '127.0.0.1',
          ATLAS_REDIS_PORT: port,
          MONGODB_DB: 'desktop_cron_' + randomBytes(8).toString('hex'),
        },
        stdout: 'inherit',
        stderr: 'inherit',
      },
    )
    owned.push(child)
    assert.equal(
      await Promise.race([child.exited, interrupted.promise]),
      0,
      'Cron worker did not finish',
    )
  } finally {
    try {
      for (const child of owned.reverse()) await stopChild(child)
      if (container && /^[0-9a-f]{64}$/.test(container)) local('rm', '-f', container)
    } finally {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      await rm(folder, { recursive: true, force: true })
    }
  }
}

async function worker() {
  assert.match(
    process.env.MONGODB_URI ?? '',
    /^mongodb:\/\/127\.0\.0\.1:\d+\/\?directConnection=true$/,
  )
  assert.match(process.env.MONGODB_DB ?? '', /^desktop_cron_[a-f0-9]{16}$/)
  assert.equal(process.env.ATLAS_REDIS_HOST, '127.0.0.1')
  const { connectDb, closeDb } = await import('../../server/src/lib/db')
  const { closeRedis } = await import('../../server/src/lib/redis')
  const { initTriggerScheduler, shutdownTriggerScheduler } =
    await import('../../server/src/lib/agent/trigger-worker')
  const { createTrigger } = await import('../../server/src/lib/agent/trigger-service/create')
  const { updateTrigger } = await import('../../server/src/lib/agent/trigger-service/update')
  const { deleteTrigger } = await import('../../server/src/lib/agent/trigger-service/delete')
  const { listTriggers } = await import('../../server/src/lib/agent/trigger-service/read')
  const { spreadWithinMinute, parseUtcCron } = await import('../../server/src/lib/cron')
  for (const [start, first, next] of [
    ['2026-03-28', '08:00', '07:00'],
    ['2026-10-24', '07:00', '08:00'],
  ] as const) {
    const local = parseUtcCron('0 9 * * *', new Date(start + 'T00:00:00Z'), 'Europe/Warsaw')
    assert.equal(local.next().toISOString().slice(11, 16), first)
    assert.equal(local.next().toISOString().slice(11, 16), next)
  }
  console.log('Verified a 09:00 Warsaw schedule across both daylight saving transitions.')
  const db = await connectDb()
  try {
    const now = new Date()
    const { insertedId: ownerID } = await db
      .collection('users')
      .insertOne({ name: 'Review owner', createdAt: now })
    const { insertedId: team } = await db.collection('teams').insertOne({
      name: 'Cron test',
      ownerID,
      createdAt: now,
      members: [{ userId: ownerID, role: 'ADMINISTRATOR' }],
    })
    const actor = { userId: ownerID.toHexString(), teamId: team.toHexString() }
    const sessionId = randomUUID()
    // A trigger message is a complete delivery for a channel. This one has
    // no connected agents or external recipients to wake.
    const target = {
      ...actor,
      kind: 'channel',
      agentSessionIds: [],
      title: 'Review',
      createdAt: now,
      updatedAt: now,
    }
    await db.collection('agent_conversations').insertMany([
      { ...target, sessionId },
      { ...target, sessionId: randomUUID() },
    ])
    assert(await initTriggerScheduler())
    const messageTemplate = 'Scheduled test review in Makassar'
    const created = await createTrigger(
      {
        name: 'Review',
        messageTemplate,
        triggerType: 'cron',
        targetSessionId: sessionId,
        cronExpression: '0 9 * * *',
        timeZone: 'Asia/Jakarta',
        enabled: false,
      },
      { ...actor, source: 'user', credentialMode: 'all' },
    )
    const key = created.id
    assert(key)
    const row = async () => (await listTriggers(actor)).find((t) => t.id === key)
    assert.equal((await row())?.nextRunAt, null)
    const second = Number(spreadWithinMinute(key, '0 9 * * *').split(' ')[0])
    const minute = Math.ceil((Date.now() + 12_000 - second * 1000) / 60_000)
    const due = new Date(minute * 60_000 + second * 1000)
    const cronExpression = [due.getUTCMinutes(), (due.getUTCHours() + 8) % 24, '*', '*', '*'].join(
      ' ',
    )
    await updateTrigger(key, actor, { cronExpression, enabled: true })
    assert.equal((await row())?.nextRunAt, new Date(+due + 3600_000).toISOString())
    await updateTrigger(key, actor, { timeZone: 'Asia/Makassar' })
    const planned = await row()
    assert.equal(planned?.nextRunAt, due.toISOString())
    assert(planned?.scheduleDescription.includes('Asia/Makassar'))
    console.log('Moved real cron schedule from Jakarta to Makassar. Waiting for', due.toISOString())
    await until(
      'a worker-confirmed scheduled run',
      async () => (await row())?.lastRunAt,
      Math.max(0, +due - Date.now()) + 20_000,
    )
    const fired = await row()
    assert(fired?.lastFiredAt && +new Date(fired.lastFiredAt) >= +due)
    const messages = await db.collection('agent_messages').find({}).toArray()
    assert.equal(messages.length, 1)
    assert.equal(messages[0]?.sessionId, sessionId)
    assert.equal(messages[0]?.userId, actor.userId)
    assert.equal(messages[0]?.parts[0]?.text, messageTemplate)
    assert.equal(messages[0]?.metadata?.sender?.id, 'trigger:' + key)
    await deleteTrigger(key, actor)
    assert.equal(await row(), undefined)
    console.log('Verified one authorized BullMQ delivery to the bound channel and trigger removal.')
  } finally {
    await shutdownTriggerScheduler()
    await closeRedis()
    await closeDb()
  }
}

if (process.argv[2] === '--worker') await worker()
else await fixture()
