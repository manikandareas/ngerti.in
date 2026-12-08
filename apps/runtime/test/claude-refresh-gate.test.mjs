import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  acquireClaudeRefreshGate,
  needsClaudeRefresh,
  readClaudeExpiryMs,
} from '../image/claude-agent-acp/refresh-gate.mjs'

async function makeConfigDir(credentials, settings) {
  const dir = await mkdtemp(join(tmpdir(), 'ngertiin-refresh-gate-'))
  if (credentials !== undefined) {
    await writeFile(join(dir, '.credentials.json'), JSON.stringify(credentials))
  }
  if (settings !== undefined) {
    await writeFile(join(dir, 'settings.json'), JSON.stringify(settings))
  }
  return dir
}

test('fast path skips locking when token expiry is comfortably in the future', async (t) => {
  const future = Date.now() + 30 * 60_000
  const dir = await makeConfigDir({ claudeAiOauth: { expiresAt: future } })
  t.after(() => rm(dir, { recursive: true, force: true }))

  assert.equal(readClaudeExpiryMs(dir), future)
  assert.equal(needsClaudeRefresh(future), false)
  assert.equal(await acquireClaudeRefreshGate(dir), null)
})

test('bypasses refresh gate for API-key runtimes and missing credentials', async (t) => {
  const expired = Date.now() - 60_000
  const apiKeyDir = await makeConfigDir(
    { claudeAiOauth: { expiresAt: expired } },
    { env: { ANTHROPIC_API_KEY: 'sk-ant-api03-test-key' } },
  )
  const emptyDir = await makeConfigDir(undefined)
  t.after(async () => {
    await rm(apiKeyDir, { recursive: true, force: true })
    await rm(emptyDir, { recursive: true, force: true })
  })

  assert.equal(readClaudeExpiryMs(apiKeyDir), null)
  assert.equal(await acquireClaudeRefreshGate(apiKeyDir), null)
  assert.equal(await acquireClaudeRefreshGate(emptyDir), null)
})

test('serializes concurrent sessions when expired and lets waiters skip once refreshed', async (t) => {
  const expired = Date.now() - 10_000
  const refreshed = Date.now() + 4 * 60 * 60_000
  const dir = await makeConfigDir({ claudeAiOauth: { expiresAt: expired } })
  t.after(() => rm(dir, { recursive: true, force: true }))

  let refreshCount = 0
  const entered = []

  const runSession = async (id) => {
    const lease = await acquireClaudeRefreshGate(dir, { pollIntervalMs: 20, waitTimeoutMs: 5_000 })
    if (!lease) {
      entered.push(`${id}:adopted`)
      return
    }
    try {
      refreshCount++
      entered.push(`${id}:refreshed`)
      await new Promise((resolve) => setTimeout(resolve, 120))
      await writeFile(join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { expiresAt: refreshed } }))
    } finally {
      lease.release()
    }
  }

  await Promise.all([runSession('s1'), runSession('s2'), runSession('s3'), runSession('s4')])

  assert.equal(refreshCount, 1)
  assert.equal(entered.filter((e) => e.endsWith(':refreshed')).length, 1)
  assert.equal(entered.filter((e) => e.endsWith(':adopted')).length, 3)
  assert.equal(readClaudeExpiryMs(dir), refreshed)
})

test('armWatch automatically releases lock once expiresAt advances on disk', async (t) => {
  const expired = Date.now() - 10_000
  const refreshed = Date.now() + 2 * 60 * 60_000
  const dir = await makeConfigDir({ claudeAiOauth: { expiresAt: expired } })
  t.after(() => rm(dir, { recursive: true, force: true }))

  const lease = await acquireClaudeRefreshGate(dir, { watchIntervalMs: 25, holdTimeoutMs: 5_000 })
  assert.ok(lease)
  lease.armWatch()

  const waiter = acquireClaudeRefreshGate(dir, { pollIntervalMs: 20, waitTimeoutMs: 5_000 })
  setTimeout(async () => {
    await writeFile(join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { expiresAt: refreshed } }))
  }, 60)

  const waiterLease = await waiter
  assert.equal(waiterLease, null)
  lease.release()
})

test('reclaims stale lock left behind by a dead process', async (t) => {
  const expired = Date.now() - 10_000
  const dir = await makeConfigDir({ claudeAiOauth: { expiresAt: expired } })
  t.after(() => rm(dir, { recursive: true, force: true }))

  const lockDir = join(dir, '.ngertiin-refresh.lock')
  await mkdir(lockDir, { mode: 0o700 })
  await writeFile(
    join(lockDir, 'owner.json'),
    JSON.stringify({ pid: 999_999_999, nonce: 'dead', acquiredAt: Date.now() - 120_000 }),
  )

  const lease = await acquireClaudeRefreshGate(dir, { pollIntervalMs: 20, staleMs: 5_000 })
  assert.ok(lease)
  const owner = JSON.parse(await readFile(join(lockDir, 'owner.json'), 'utf8'))
  assert.equal(owner.pid, process.pid)
  lease.release()
})
