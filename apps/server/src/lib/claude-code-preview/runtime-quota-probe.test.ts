import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, expect, test } from 'bun:test'

import { parseQuotaReading, RUNTIME_QUOTA_PROBE } from './runtime-quota-probe'

const homes: string[] = []

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

type FakeSdkSpec = {
  init: unknown
  usage?: unknown
  omitUsageMethod?: boolean
}

/** Runs the probe the way the runtime does, with a fake Claude Agent SDK module. */
function probe(
  files: Record<string, unknown>,
  sdkSpec: FakeSdkSpec,
  claudeJson?: Record<string, unknown>,
) {
  const home = mkdtempSync(join(tmpdir(), 'quota-probe-'))

  homes.push(home)
  for (const [name, value] of Object.entries(files)) {
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(join(home, '.claude', name), JSON.stringify(value))
  }
  if (claudeJson) {
    writeFileSync(join(home, '.claude.json'), JSON.stringify(claudeJson))
  }
  const sdkPath = join(home, 'fake-claude-sdk.mjs')

  writeFileSync(
    sdkPath,
    `export function query({ prompt, options }) {
      void prompt.next().catch(() => {});
      const handle = {
        async initializationResult() { return ${JSON.stringify(sdkSpec.init)}; },
      };
      ${
        sdkSpec.omitUsageMethod
          ? ''
          : `handle.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET = async () => (${JSON.stringify(sdkSpec.usage ?? null)});`
      }
      return handle;
    }\n`,
  )
  writeFileSync(join(home, 'params.json'), JSON.stringify({ provider: 'claude-code' }))
  writeFileSync(join(home, 'probe.mjs'), RUNTIME_QUOTA_PROBE)
  // Guard that the Claude probe never uses direct HTTP fetch.
  writeFileSync(
    join(home, 'ban-fetch.mjs'),
    `globalThis.fetch = async () => { throw new Error('unexpected direct HTTP fetch'); }`,
  )
  const run = spawnSync(
    process.execPath,
    ['--preload', join(home, 'ban-fetch.mjs'), join(home, 'probe.mjs'), home],
    {
      env: { HOME: home, PATH: process.env.PATH, NGERTIIN_CLAUDE_SDK_PATH: sdkPath },
      encoding: 'utf8',
    },
  )

  return { reading: parseQuotaReading(run.stdout), stdout: run.stdout }
}

test('probes Claude subscription usage through the SDK control API without direct HTTP fetch', () => {
  const rateLimits = {
    five_hour: { utilization: 18, resets_at: '2026-12-08T18:00:00Z' },
    seven_day: { utilization: 44, resets_at: '2026-12-14T00:00:00Z' },
  }
  const { reading } = probe(
    {},
    {
      init: { account: { tokenSource: 'keychain', subscriptionType: 'max' } },
      usage: { subscription_type: 'max', rate_limits_available: true, rate_limits: rateLimits },
    },
  )

  expect(reading).toEqual({
    usage: rateLimits,
    plan: 'max',
  })
})

test('a runtime with no Claude sign-in reports Sign in required', () => {
  const { reading } = probe(
    {},
    {
      init: { account: { tokenSource: 'none', apiKeySource: 'none' } },
      usage: { rate_limits_available: false, rate_limits: null },
    },
  )

  expect(reading).toEqual({ error: 'Sign in required', asked: true })
})

test('an API key in Claude settings is signed in, with no usage to read, before spawning SDK', () => {
  const key = 'sk-ant-api03-not-a-real-key-0123456789'

  expect(
    probe(
      { 'settings.json': { env: { ANTHROPIC_API_KEY: key } } },
      { init: { account: { tokenSource: 'none' } } },
    ).reading,
  ).toEqual({
    error: 'Subscription usage is unavailable for API-key runtimes',
  })
  // Settings without a key fall through to the SDK check.
  expect(
    probe(
      { 'settings.json': { env: {} } },
      { init: { account: { tokenSource: 'none', apiKeySource: 'none' } } },
    ).reading,
  ).toEqual({ error: 'Sign in required', asked: true })
})

test('an API key reported by the SDK account returns the API-key unavailable reason', () => {
  const { reading } = probe(
    {},
    {
      init: { account: { tokenSource: 'none', apiKeySource: 'ANTHROPIC_API_KEY' } },
      usage: { rate_limits_available: false, rate_limits: null },
    },
  )

  expect(reading).toEqual({
    error: 'Subscription usage is unavailable for API-key runtimes',
    asked: true,
  })
})

test('the probe names the Claude account by a hash of its UUID, never the email', () => {
  const { reading, stdout } = probe(
    {},
    {
      init: {
        account: { tokenSource: 'oauth', subscriptionType: 'pro', email: 'a@example.com' },
      },
      usage: { subscription_type: 'pro', rate_limits_available: true, rate_limits: {} },
    },
    { oauthAccount: { accountUuid: 'acc-1', emailAddress: 'a@example.com' } },
  )

  expect(stdout).not.toContain('a@example.com')
  expect(reading).toEqual({
    usage: {},
    plan: 'pro',
    accountKey: createHash('sha256').update('claude-code:acc-1').digest('hex').slice(0, 16),
  })
})

test('a reading keeps only a 16-hex account key', () => {
  expect(parseQuotaReading('__NGERTIIN_QUOTA__{"usage":{},"accountKey":"a@example.com"}\n')).toEqual(
    {
      usage: {},
    },
  )
})
