import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import { installAuthJson } from '../image/codex-login.mjs'
import { ngertiinCodexSessionConfig } from '../image/codex-acp/session-config.mjs'
import { sanitizeShellEnv } from '../image/provider-slot.mjs'
import { ngertiinClaudeSessionEnv } from '../image/session-home.mjs'

const root = mkdtempSync(join(tmpdir(), 'ngertiin-shell-credentials-'))
const runtimeHome = join(root, 'runtime-home')
const runtimeEnv = { HOME: runtimeHome, PATH: process.env.PATH }

after(() => rmSync(root, { recursive: true, force: true }))

test('codex sign-in installs auth.json with mode 0600', async () => {
  const codexDir = join(runtimeHome, '.codex')
  await installAuthJson('{"auth_mode":"chatgpt","tokens":{"access_token":"secret"}}', codexDir)
  assert.equal(statSync(join(codexDir, 'auth.json')).mode & 0o777, 0o600)
})

test('agent shells never inherit credential paths, raw API keys, or proxy tokens', () => {
  const shellConfig = ngertiinCodexSessionConfig(
    {},
    {
      'ai.ngertiin/codex': {
        env: {
          NGERTIIN_SESSION_ID: 'session-2',
          NGERTIIN_TOKEN: 'turn-token',
          NGERTIIN_LLM_PROXY_TOKEN: 'proxy-jwt-secret',
          OPENAI_API_KEY: 'sk-raw-secret',
        },
      },
    },
    {
      ...runtimeEnv,
      CODEX_HOME: join(runtimeHome, '.codex'),
      OPENAI_API_KEY: 'sk-ambient',
      ANTHROPIC_API_KEY: 'sk-ant-ambient',
    },
  )

  const shellEnv = shellConfig.shell_environment_policy.set
  for (const key of ['CODEX_HOME', 'NGERTIIN_LLM_PROXY_TOKEN', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY'])
    assert.equal(shellEnv[key], undefined, key)

  assert.deepEqual(
    sanitizeShellEnv({ SAFE: 'ok', ANTHROPIC_API_KEY: 'sk-ant-123', NGERTIIN_LLM_PROXY_TOKEN: 'jwt' }),
    { SAFE: 'ok' },
  )
})

test('API-key connections point Claude Code at the LLM proxy and drop every other credential', () => {
  const session = {
    NGERTIIN_SESSION_ID: 'session-3',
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
  // A subscription session keeps the computer's own login, in the runtime's config dir.
  const sub = ngertiinClaudeSessionEnv({}, { NGERTIIN_SESSION_ID: 'session-4' }, runtimeEnv)
  assert.equal(sub.ANTHROPIC_BASE_URL, undefined)
  assert.equal(sub.CLAUDE_CONFIG_DIR, join(runtimeHome, '.claude'))
})
