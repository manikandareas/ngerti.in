import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { probeClaudeUsageWithSdk } from '../image/claude-usage-probe.mjs'

function makeFakeSdk({ init, usage, omitUsageMethod = false }) {
  let aborted = false
  let receivedOptions = null
  const sdk = {
    query({ prompt, options }) {
      receivedOptions = options
      options.abortController.signal.addEventListener('abort', () => {
        aborted = true
      })
      // Drain the never-yielding generator only after abort to verify prompt never yields.
      void prompt.next().catch(() => {})
      const handle = {
        async initializationResult() {
          return init
        },
      }
      if (!omitUsageMethod) {
        handle.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET = async (opts) => {
          assert.deepEqual(opts, { skipBehaviors: true })
          return usage
        }
      }
      return handle
    },
  }
  return {
    sdk,
    wasAborted: () => aborted,
    getOptions: () => receivedOptions,
  }
}

test('probes subscription usage via SDK control API without reading .credentials.json', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-usage-probe-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await writeFile(
    join(home, '.claude.json'),
    JSON.stringify({ oauthAccount: { accountUuid: 'acc-42', emailAddress: 'user@example.com' } }),
  )

  const rateLimits = {
    five_hour: { utilization: 24.5, resets_at: '2026-12-08T18:00:00Z' },
    seven_day: { utilization: 40, resets_at: '2026-12-14T00:00:00Z' },
  }
  const fake = makeFakeSdk({
    init: { account: { subscriptionType: 'max', tokenSource: 'keychain', email: 'user@example.com' } },
    usage: { subscription_type: 'max', rate_limits_available: true, rate_limits: rateLimits },
  })

  const result = await probeClaudeUsageWithSdk({ home, sdk: fake.sdk })

  assert.equal(fake.wasAborted(), true)
  assert.equal(fake.getOptions().persistSession, false)
  assert.deepEqual(fake.getOptions().allowedTools, [])
  assert.equal(fake.getOptions().env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false')
  assert.deepEqual(result, {
    usage: rateLimits,
    plan: 'max',
    accountKey: createHash('sha256').update('claude-code:acc-42').digest('hex').slice(0, 16),
  })
})

test('reports Sign in required when SDK account reports tokenSource none without credentials', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-usage-probe-signedout-'))
  t.after(() => rm(home, { recursive: true, force: true }))

  const fake = makeFakeSdk({
    init: { account: { tokenSource: 'none', apiKeySource: 'none' } },
    usage: { rate_limits_available: false, rate_limits: null },
  })

  const result = await probeClaudeUsageWithSdk({ home, sdk: fake.sdk })
  assert.equal(fake.wasAborted(), true)
  assert.deepEqual(result, { error: 'Sign in required', asked: true })
})

test('reports API-key unavailable before spawning SDK when settings.json has ANTHROPIC_API_KEY', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-usage-probe-apikey-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, '.claude'), { recursive: true })
  await writeFile(
    join(home, '.claude', 'settings.json'),
    JSON.stringify({ env: { ANTHROPIC_API_KEY: 'sk-ant-api03-test' } }),
  )

  let called = false
  const result = await probeClaudeUsageWithSdk({
    home,
    sdk: {
      query() {
        called = true
        throw new Error('should not spawn')
      },
    },
  })

  assert.equal(called, false)
  assert.deepEqual(result, { error: 'Subscription usage is unavailable for API-key runtimes' })
})

test('reports API-key unavailable when SDK account reports apiKeySource', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-usage-probe-sdk-apikey-'))
  t.after(() => rm(home, { recursive: true, force: true }))

  const fake = makeFakeSdk({
    init: { account: { tokenSource: 'none', apiKeySource: 'ANTHROPIC_API_KEY' } },
    usage: { rate_limits_available: false, rate_limits: null },
  })

  const result = await probeClaudeUsageWithSdk({ home, sdk: fake.sdk })
  assert.deepEqual(result, {
    error: 'Subscription usage is unavailable for API-key runtimes',
    asked: true,
  })
})

test('reports clear error when SDK lacks experimental usage method', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-usage-probe-nomethod-'))
  t.after(() => rm(home, { recursive: true, force: true }))

  const fake = makeFakeSdk({
    init: { account: { subscriptionType: 'pro', tokenSource: 'oauth' } },
    omitUsageMethod: true,
  })

  const result = await probeClaudeUsageWithSdk({ home, sdk: fake.sdk })
  assert.deepEqual(result, { error: 'Claude Agent SDK does not expose usage lookup' })
})
