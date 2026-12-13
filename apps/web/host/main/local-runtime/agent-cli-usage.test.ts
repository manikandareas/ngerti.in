import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, test } from 'node:test'

import { readAccountKey } from './agent-account.ts'
import { readAgentUsage } from './agent-cli-usage.ts'

const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

function homeWith(file: string, contents: unknown): string {
  const home = mkdtempSync(path.join(os.tmpdir(), 'usage-'))

  mkdirSync(path.join(home, path.dirname(file)), { recursive: true })
  writeFileSync(path.join(home, file), JSON.stringify(contents))

  return home
}

function stubFetch(handler: (url: string, headers: Record<string, string>) => Response) {
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(
      handler(String(input), (init?.headers ?? {}) as Record<string, string>),
    )) as typeof fetch
}

test('asks Anthropic with the credential this computer holds', async () => {
  const home = homeWith('.claude/.credentials.json', {
    claudeAiOauth: { accessToken: 'sk-ant-oat-local' },
  })
  const seen: { url?: string; auth?: string; beta?: string } = {}

  stubFetch((url, headers) => {
    seen.url = url
    seen.auth = headers.authorization
    seen.beta = headers['anthropic-beta']

    return Response.json({ seven_day: { utilization: 12, resets_at: null } })
  })
  try {
    assert.deepEqual(await readAgentUsage('claude-code', { HOME: home }), {
      seven_day: { utilization: 12, resets_at: null },
    })
    assert.equal(seen.url, 'https://api.anthropic.com/api/oauth/usage')
    assert.equal(seen.auth, 'Bearer sk-ant-oat-local')
    assert.equal(seen.beta, 'oauth-2025-04-20')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('sends the ChatGPT account id when Codex recorded one', async () => {
  const home = homeWith('.codex/auth.json', {
    tokens: { access_token: 'chatgpt-local', account_id: 'acct_1' },
  })
  let account: string | undefined

  stubFetch((url, headers) => {
    account = headers['chatgpt-account-id']
    assert.equal(url, 'https://chatgpt.com/backend-api/wham/usage')

    return Response.json({ plan_type: 'plus' })
  })
  try {
    assert.deepEqual(await readAgentUsage('codex', { HOME: home }), { plan_type: 'plus' })
    assert.equal(account, 'acct_1')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('an API-key runtime does not query the subscription still on disk', async () => {
  const codex = homeWith('.codex/auth.json', {
    auth_mode: 'apikey',
    tokens: { access_token: 'stale-subscription' },
  })
  const claude = homeWith('.claude/.credentials.json', {
    claudeAiOauth: { accessToken: 'stale-subscription' },
  })

  writeFileSync(
    path.join(claude, '.claude/settings.json'),
    JSON.stringify({ env: { ANTHROPIC_API_KEY: 'fixture-key' } }),
  )
  let requests = 0

  stubFetch(() => {
    requests++

    return Response.json({})
  })

  try {
    assert.equal(await readAgentUsage('codex', { HOME: codex }), undefined)
    assert.equal(await readAgentUsage('claude-code', { HOME: claude }), undefined)
    assert.equal(requests, 0)
  } finally {
    rmSync(codex, { recursive: true, force: true })
    rmSync(claude, { recursive: true, force: true })
  }
})

test('the selected account must match before and after the reading', async () => {
  const auth = (account: string) => ({
    tokens: {
      access_token: `token-${account}`,
      id_token: `fixture.${Buffer.from(
        JSON.stringify({
          'https://api.openai.com/auth': {
            chatgpt_account_id: 'workspace',
            chatgpt_user_id: account,
          },
        }),
      ).toString('base64url')}.fixture`,
    },
  })
  const home = homeWith('.codex/auth.json', auth('first'))
  const env = { HOME: home }
  let requests = 0

  stubFetch((_url, headers) => {
    requests++
    assert.equal(headers.authorization, 'Bearer token-first')
    writeFileSync(path.join(home, '.codex/auth.json'), JSON.stringify(auth('second')))

    return Response.json({ plan_type: 'plus' })
  })
  try {
    const first = await readAccountKey('codex', env)

    assert.ok(first)
    assert.equal(await readAgentUsage('codex', env, first), undefined)
    assert.equal(await readAgentUsage('codex', env, first), undefined)
    assert.equal(requests, 1)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('a one-year Claude token suppresses ordinary OAuth usage until it expires', async () => {
  const home = homeWith('.claude/.credentials.json', {
    claudeAiOauth: { accessToken: 'fixture-oauth' },
  })
  const tokenPath = path.join(home, '.claude/.ngertiin-oauth-token.json')
  let requests = 0

  stubFetch((_url, headers) => {
    requests++
    assert.equal(headers.authorization, 'Bearer fixture-oauth')

    return Response.json({ seven_day: { utilization: 10 } })
  })
  try {
    writeFileSync(
      tokenPath,
      JSON.stringify({
        token: 'fixture-one-year',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    )
    assert.equal(await readAgentUsage('claude-code', { HOME: home }), undefined)
    assert.equal(requests, 0)
    writeFileSync(
      tokenPath,
      JSON.stringify({ token: 'fixture-one-year', expiresAt: new Date(0).toISOString() }),
    )
    assert.deepEqual(await readAgentUsage('claude-code', { HOME: home }), {
      seven_day: { utilization: 10 },
    })
    assert.equal(requests, 1)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('provider output is cancelled before buffering a large response', async () => {
  const home = homeWith('.codex/auth.json', { tokens: { access_token: 'fixture' } })
  let cancelled = false

  stubFetch(
    () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new Uint8Array(100_001))
          },
          cancel() {
            cancelled = true
          },
        }),
      ),
  )
  try {
    assert.equal(await readAgentUsage('codex', { HOME: home }), undefined)
    assert.equal(cancelled, true)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('no credential, a refusal, or an unreachable provider all report nothing', async () => {
  const empty = mkdtempSync(path.join(os.tmpdir(), 'usage-'))

  stubFetch(() => {
    throw new Error('the provider must not be asked without a credential')
  })
  try {
    assert.equal(await readAgentUsage('claude-code', { HOME: empty }), undefined)
    assert.equal(await readAgentUsage('codex', { HOME: empty }), undefined)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }

  const home = homeWith('.claude/.credentials.json', { claudeAiOauth: { accessToken: 'x' } })

  try {
    stubFetch(() => new Response('rate limited', { status: 429 }))
    assert.equal(await readAgentUsage('claude-code', { HOME: home }), undefined)
    globalThis.fetch = (() => Promise.reject(new Error('offline'))) as typeof fetch
    assert.equal(await readAgentUsage('claude-code', { HOME: home }), undefined)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('an explicit config directory wins over the home default', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'usage-'))
  const elsewhere = homeWith('cfg/.credentials.json', { claudeAiOauth: { accessToken: 'moved' } })
  let auth: string | undefined

  stubFetch((_url, headers) => {
    auth = headers.authorization

    return Response.json({})
  })
  try {
    await readAgentUsage('claude-code', {
      HOME: home,
      CLAUDE_CONFIG_DIR: path.join(elsewhere, 'cfg'),
    })
    assert.equal(auth, 'Bearer moved')
  } finally {
    rmSync(home, { recursive: true, force: true })
    rmSync(elsewhere, { recursive: true, force: true })
  }
})
