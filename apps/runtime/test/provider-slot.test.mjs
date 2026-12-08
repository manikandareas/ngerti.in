import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { installAuthJson, resolveCodexAuthDirectory } from '../image/codex-login.mjs'
import { ngertiinCodexSessionConfig } from '../image/codex-acp/session-config.mjs'
import {
  ensureProviderSlotHome,
  providerSlotAdapterEnv,
  sanitizeShellEnv,
} from '../image/provider-slot.mjs'
import { ngertiinClaudeSessionEnv } from '../image/session-home.mjs'

const root = mkdtempSync(join(tmpdir(), 'ngertiin-provider-slots-'))
const providersDir = join(root, 'providers')
const runtimeHome = join(root, 'runtime-home')
const runtimeEnv = { HOME: runtimeHome, NGERTIIN_PROVIDERS_DIR: providersDir, PATH: process.env.PATH }

after(() => rmSync(root, { recursive: true, force: true }))

test('provider slots create isolated 0700 homes and reject traversal identifiers', () => {
  const slotA = ensureProviderSlotHome('conn-alpha-01', runtimeEnv)
  const slotB = ensureProviderSlotHome('conn-beta-02', runtimeEnv)

  assert.notEqual(slotA, slotB)
  assert.equal(slotA, join(providersDir, 'conn-alpha-01', 'home'))
  assert.equal(statSync(slotA).mode & 0o777, 0o700)
  assert.equal(statSync(join(providersDir, 'conn-alpha-01')).mode & 0o777, 0o700)

  for (const bad of ['', '../escape', 'a/b', '.hidden', 'space here']) {
    assert.throws(() => ensureProviderSlotHome(bad, runtimeEnv), /Invalid provider connection slot/)
  }
})

test('codex slot installs auth.json with mode 0600 inside isolated 0700 .codex dir', async () => {
  const codexDir = resolveCodexAuthDirectory('conn-codex-1', runtimeEnv)
  assert.equal(codexDir, join(providersDir, 'conn-codex-1', 'home', '.codex'))
  assert.equal(statSync(codexDir).mode & 0o777, 0o700)

  await installAuthJson('{"auth_mode":"chatgpt","tokens":{"access_token":"secret"}}', codexDir)
  assert.equal(statSync(join(codexDir, 'auth.json')).mode & 0o777, 0o600)
})

test('ACP adapters scope provider auth home strictly to bound slot without leaking to shell env', () => {
  const opencodeSlotEnv = agentEnv(
    'opencode',
    {
      env: {
        NGERTIIN_SESSION_ID: 'session-1',
        NGERTIIN_PROVIDER_CONNECTION_ID: 'conn-opencode-1',
      },
    },
    runtimeEnv,
  )
  assert.equal(
    opencodeSlotEnv.XDG_DATA_HOME,
    join(providersDir, 'conn-opencode-1', 'home', '.local', 'share'),
  )
  assert.notEqual(opencodeSlotEnv.HOME, opencodeSlotEnv.NGERTIIN_PROVIDER_SLOT_HOME)

  const claudeEnv = ngertiinClaudeSessionEnv(
    {},
    { NGERTIIN_SESSION_ID: 'session-1', NGERTIIN_PROVIDER_CONNECTION_ID: 'conn-claude-1' },
    runtimeEnv,
  )
  assert.equal(claudeEnv.CLAUDE_CONFIG_DIR, join(providersDir, 'conn-claude-1', 'home', '.claude'))
  assert.notEqual(claudeEnv.HOME, join(providersDir, 'conn-claude-1', 'home'))

  const codexSlot = providerSlotAdapterEnv('codex', 'conn-codex-2', runtimeEnv)
  const shellConfig = ngertiinCodexSessionConfig(
    {},
    {
      'ai.ngertiin/codex': {
        env: {
          NGERTIIN_SESSION_ID: 'session-2',
          NGERTIIN_TOKEN: 'turn-token',
          NGERTIIN_PROVIDER_CONNECTION_ID: 'conn-codex-2',
          NGERTIIN_LLM_PROXY_TOKEN: 'proxy-jwt-secret',
          OPENAI_API_KEY: 'sk-raw-secret',
        },
      },
    },
    {
      ...runtimeEnv,
      ...codexSlot,
      OPENAI_API_KEY: 'sk-ambient',
      ANTHROPIC_API_KEY: 'sk-ant-ambient',
    },
  )

  const shellEnv = shellConfig.shell_environment_policy.set
  assert.equal(shellEnv.CODEX_HOME, undefined)
  assert.equal(shellEnv.NGERTIIN_PROVIDER_SLOT_HOME, undefined)
  assert.equal(shellEnv.NGERTIIN_PROVIDER_CONNECTION_ID, undefined)
  assert.equal(shellEnv.NGERTIIN_LLM_PROXY_TOKEN, undefined)
  assert.equal(shellEnv.OPENAI_API_KEY, undefined)
  assert.equal(shellEnv.ANTHROPIC_API_KEY, undefined)
  assert.equal(
    Object.values(shellEnv).some((value) => String(value).startsWith(providersDir)),
    false,
  )

  const sanitized = sanitizeShellEnv(
    {
      SAFE: 'ok',
      LEAKED_PATH: join(providersDir, 'conn-alpha-01', 'home'),
      ANTHROPIC_API_KEY: 'sk-ant-123',
      NGERTIIN_LLM_PROXY_TOKEN: 'jwt',
    },
    runtimeEnv,
  )
  assert.deepEqual(sanitized, { SAFE: 'ok' })
})

test('API-key connections point Claude Code at the LLM proxy and drop every other credential', () => {
  const session = {
    NGERTIIN_SESSION_ID: 'session-3',
    NGERTIIN_PROVIDER_CONNECTION_ID: 'conn-anthropic-1',
    NGERTIIN_LLM_PROXY_URL: 'https://cp.example/internal/llm-proxy/anthropic-api',
    NGERTIIN_LLM_PROXY_TOKEN: 'proxy-jwt',
  }
  const env = ngertiinClaudeSessionEnv(
    { ...session, ANTHROPIC_API_KEY: 'sk-ant-ambient', CLAUDE_CODE_OAUTH_TOKEN: 'oauth' },
    session,
    runtimeEnv,
  )
  assert.equal(env.ANTHROPIC_BASE_URL, session.NGERTIIN_LLM_PROXY_URL)
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'proxy-jwt')
  for (const key of [
    'ANTHROPIC_API_KEY',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'NGERTIIN_LLM_PROXY_TOKEN',
    'NGERTIIN_LLM_PROXY_URL',
  ])
    assert.equal(env[key], undefined, key)
  // A subscription session keeps its own login untouched.
  const sub = ngertiinClaudeSessionEnv({}, { NGERTIIN_SESSION_ID: 'session-4' }, runtimeEnv)
  assert.equal(sub.ANTHROPIC_BASE_URL, undefined)
})
