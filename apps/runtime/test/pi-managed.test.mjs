import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { piAgentDir, piProxyConfig } from '../image/pi-session.mjs'

const proxyUrl = 'https://cp.example/internal/llm-proxy'
const managed = {
  NGERTIIN_LLM_PROXY_URL: `${proxyUrl}/managed/custom-openai`,
  NGERTIIN_LLM_PROXY_MODELS: 'deepseek-flash-test',
  NGERTIIN_LLM_PROXY_TOKEN: 'synthetic-run-token',
}
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

function home(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-managed-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('the Pi adapter pins a managed run to one text model and only its run token', (t) => {
  const dir = home(t)
  const root = join(dir, '.pi', 'agent')
  mkdirSync(root, { recursive: true })
  const auth = { 'custom-openai': { type: 'api_key', key: 'synthetic-root-key' } }
  writeFileSync(join(root, 'auth.json'), JSON.stringify(auth))
  writeFileSync(join(root, 'models.json'), JSON.stringify({ providers: { customer: {} } }))
  writeFileSync(
    join(root, 'settings.json'),
    JSON.stringify({
      defaultProvider: 'deepseek',
      defaultModel: 'customer-model',
      retry: { enabled: true },
    }),
  )
  const session = () =>
    agentEnv(
      'pi',
      {
        env: { NGERTIIN_SESSION_ID: 'managed-test', NGERTIIN_TOKEN: 't', ...managed },
      },
      { HOME: dir, PATH: '/bin', OPENAB_CREDENTIALS_DIR: '/run/creds/test' },
    ).PI_CODING_AGENT_DIR

  const agent = session()
  assert.notEqual(agent, root)
  assert.equal(existsSync(join(agent, 'auth.json')), false)
  // A login left by a previous turn must not take priority over the proxy.
  writeFileSync(join(agent, 'auth.json'), JSON.stringify(auth))
  assert.equal(session(), agent)
  assert.equal(existsSync(join(agent, 'auth.json')), false)
  assert.deepEqual(readJson(join(root, 'auth.json')), auth)
  const { providers } = readJson(join(agent, 'models.json'))
  assert.deepEqual(Object.keys(providers), ['custom-openai'])
  const provider = providers['custom-openai']
  assert.equal(provider.baseUrl, managed.NGERTIIN_LLM_PROXY_URL)
  assert.equal(provider.apiKey, "!cat '/run/creds/test/NGERTIIN_LLM_PROXY_TOKEN'")
  assert.equal(provider.api, 'openai-completions')
  assert.deepEqual(provider.models, [
    {
      id: managed.NGERTIIN_LLM_PROXY_MODELS,
      input: ['text'],
      contextWindow: 128000,
      maxTokens: 16000,
      reasoning: false,
      compat: {
        supportsStore: false,
        supportsDeveloperRole: false,
        supportsReasoningEffort: false,
        supportsUsageInStreaming: true,
        maxTokensField: 'max_tokens',
        supportsStrictMode: false,
      },
    },
  ])
  const settings = readJson(join(agent, 'settings.json'))
  assert.equal(settings.defaultProvider, 'custom-openai')
  assert.equal(settings.defaultModel, managed.NGERTIIN_LLM_PROXY_MODELS)
  assert.deepEqual(settings.retry, { enabled: false })
  assert.doesNotMatch(
    JSON.stringify({ providers, settings }),
    /synthetic-root-key|synthetic-run-token/,
  )
})

test('the fallback token reference is resolved at request time', () => {
  const proxy = piProxyConfig(managed, {})
  assert.equal(proxy.managed, true)
  assert.equal(proxy.models.providers['custom-openai'].apiKey, '$NGERTIIN_LLM_PROXY_TOKEN')
  assert.doesNotMatch(JSON.stringify(proxy), /synthetic-run-token/)
})

test('managed sessions reject zero or multiple models', () => {
  for (const models of [undefined, '', ',,', 'flash,other']) {
    const config = { ...managed, NGERTIIN_LLM_PROXY_MODELS: models }
    assert.throws(() => piProxyConfig(config, {}), /Expected a single managed model/)
  }
})

test('the adapter refuses a shared home for managed sessions', (t) => {
  const dir = home(t)
  assert.throws(() => piAgentDir(dir, dir, dir, piProxyConfig(managed, {})), /needs a session home/)
})

test('ordinary custom endpoints keep their own model lists and retry policy', (t) => {
  const dir = home(t)
  const workspace = join(dir, 'workspace')
  mkdirSync(workspace)
  for (const models of [[], [managed.NGERTIIN_LLM_PROXY_MODELS], ['a', 'b']]) {
    const config = {
      NGERTIIN_LLM_PROXY_URL: `${proxyUrl}/custom-openai`,
      NGERTIIN_LLM_PROXY_MODELS: models.join(','),
    }
    const proxy = piProxyConfig(config, {})
    assert.equal(proxy.managed, undefined)
    assert.equal(proxy.model, models[0])
    assert.deepEqual(
      proxy.models.providers['custom-openai'].models,
      models.map((id) => ({ id })),
    )
    const agent = piAgentDir(dir, join(dir, 'session'), workspace, proxy)
    assert.equal(readJson(join(agent, 'settings.json')).retry, undefined)
  }
})
