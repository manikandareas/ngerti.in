import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

import { agentEnv } from '../image/acp-shim.mjs'
import { listedModels, runPiLogin } from '../image/pi-login.mjs'
import { literal, piTurnError, redactKeys, writePiMcpServers } from '../image/pi-session.mjs'

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const LOGIN = { deepseek: { type: 'api_key', key: 'sk-test' } }

test('each conversation and each teammate in it runs Pi from an agent directory of its own', () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-runtime-'))
  try {
    const root = join(home, '.pi', 'agent')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'auth.json'), JSON.stringify(LOGIN))
    writeFileSync(
      join(root, 'settings.json'),
      JSON.stringify({ defaultProvider: 'deepseek', defaultModel: 'deepseek-chat', theme: 'x' }),
    )
    const runtimeEnv = { HOME: home, PATH: '/bin', NGERTIIN_AGENT_EXECUTABLE: '/opt/pi/bin/pi' }
    const env = (session) => agentEnv('pi', { env: session }, runtimeEnv)
    const owner = env({ NGERTIIN_SESSION_ID: 'conversation-a', NGERTIIN_TOKEN: 'a' })
    const other = env({ NGERTIIN_SESSION_ID: 'conversation-b', NGERTIIN_TOKEN: 'b' })
    const teammate = env({
      NGERTIIN_SESSION_ID: 'conversation-a',
      NGERTIIN_SESSION_ACTOR: 'teammate',
      NGERTIIN_TOKEN: 't',
    })
    const dirs = [owner, other, teammate].map((e) => e.PI_CODING_AGENT_DIR)
    assert.equal(new Set(dirs).size, 3)
    for (const dir of dirs) {
      assert.notEqual(dir, root)
      // Signed in with the root's login, on the model the sign-in chose.
      assert.deepEqual(readJson(join(dir, 'auth.json')), LOGIN)
      const settings = readJson(join(dir, 'settings.json'))
      assert.equal(settings.defaultProvider, 'deepseek')
      assert.equal(settings.defaultModel, 'deepseek-chat')
      assert.equal(settings.theme, undefined)
      assert.equal(settings.quietStartup, true)
      assert.equal(settings.defaultProjectTrust, 'never')
    }
    // pi-acp runs the CLI the computer names.
    assert.equal(owner.PI_ACP_PI_COMMAND, '/opt/pi/bin/pi')
    assert.equal(agentEnv('pi', undefined, { HOME: home }).PI_ACP_PI_COMMAND, 'pi')
    // A conversation opened after a new sign-in uses the new key.
    const renewed = { deepseek: { type: 'api_key', key: 'sk-new' } }
    writeFileSync(join(root, 'auth.json'), JSON.stringify(renewed))
    const again = env({ NGERTIIN_SESSION_ID: 'conversation-a', NGERTIIN_TOKEN: 'a' })
    assert.deepEqual(readJson(join(again.PI_CODING_AGENT_DIR, 'auth.json')), renewed)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("a session's MCP servers become the mcp.json Pi reads", () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-mcp-'))
  try {
    writePiMcpServers(dir, [
      {
        name: 'ngertiin',
        command: '/usr/bin/node',
        args: ['bridge.mjs'],
        env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: '/run/creds' }],
      },
      {
        type: 'http',
        name: 'web',
        url: 'https://example.com/mcp',
        headers: [{ name: 'X-Key', value: 'v' }],
      },
      { type: 'http', name: 'ngertiin-tools', url: 'https://example.com/tools' },
    ])
    assert.deepEqual(readJson(join(dir, 'mcp.json')), {
      mcpServers: {
        ngertiin: {
          command: '/usr/bin/node',
          args: ['bridge.mjs'],
          env: { OPENAB_CREDENTIALS_DIR: '/run/creds' },
          exposure: 'deferred',
        },
        web: { url: 'https://example.com/mcp', headers: { 'X-Key': 'v' }, exposure: 'deferred' },
        'ngertiin-tools': {
          url: 'https://example.com/tools',
          headers: {},
          exposure: 'deferred',
          toolExposure: {
            channel_post: 'direct',
            create_thread: 'direct',
            lookup_work: 'direct',
            send_message_to_thread: 'direct',
            report_task: 'direct',
          },
        },
      },
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the models a provider offers are read from pi --list-models', () => {
  const output =
    'provider   model              context  max-out\n' +
    'deepseek   deepseek-chat      128K     8K\n' +
    'deepseek   deepseek-reasoner  128K     64K\n' +
    'openai     gpt-5              400K     128K\n'
  assert.deepEqual(listedModels(output, 'deepseek'), ['deepseek-chat', 'deepseek-reasoner'])
  assert.deepEqual(listedModels(output, 'anthropic'), [])
})

const LISTING =
  'provider model\ndeepseek deepseek-chat\ndeepseek deepseek-v4-pro\nxai grok-3\nxai grok-code\n'

async function signIn(answers, { ready = true, home } = {}) {
  const frames = []
  const calls = []
  const lines = (async function* () {
    yield* answers
  })()
  const run = async (args, agentDir) => {
    calls.push({ args, agentDir, auth: readJson(join(agentDir, 'auth.json')) })
    return args[0] === 'auth' ? JSON.stringify({ status: ready ? 'ready' : 'missing' }) : LISTING
  }
  const result = runPiLogin({ lines, emit: (frame) => frames.push(frame), home, run })
  return { frames, calls, result }
}

test("Pi signs in with an API key and starts on Pi's default model for the provider", async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    const { frames, calls, result } = await signIn(['deepseek', 'sk-test'], { home })
    await result
    const dir = join(home, '.pi', 'agent')
    // No model to choose: it can be changed in any conversation.
    assert.deepEqual(
      frames.map((frame) => frame.type),
      ['choose', 'input', 'authenticated'],
    )
    assert.equal(frames[1].secret, true)
    // Pi is asked with the key in its file, never on its command line.
    assert.deepEqual(calls[0].args, ['auth', 'check', '--provider', 'deepseek', '--json'])
    assert.deepEqual(calls[0].auth, { deepseek: { type: 'api_key', key: 'sk-test' } })
    assert.ok(calls.every(({ args }) => !args.includes('sk-test')))
    assert.deepEqual(readJson(join(dir, 'auth.json')), {
      deepseek: { type: 'api_key', key: 'sk-test' },
    })
    assert.deepEqual(readJson(join(dir, 'settings.json')), {
      defaultProvider: 'deepseek',
      defaultModel: 'deepseek-v4-pro',
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('a provider whose default Pi no longer lists starts on the first model it lists', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    const { result } = await signIn(['xai', 'xai-test'], { home })
    await result
    assert.deepEqual(readJson(join(home, '.pi', 'agent', 'settings.json')), {
      defaultProvider: 'xai',
      defaultModel: 'grok-3',
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('the sign-in a computer runs asks for a provider and a key, then is done', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    // A stand-in for the pi CLI: it accepts the key and lists two DeepSeek models.
    const pi = join(home, 'pi')
    writeFileSync(
      pi,
      [
        '#!/bin/sh',
        'case "$1" in',
        `  auth) echo '{"status":"ready"}' ;;`,
        `  --list-models) printf 'provider model\\ndeepseek deepseek-chat\\ndeepseek deepseek-v4-pro\\n' ;;`,
        '  *) exit 1 ;;',
        'esac',
        '',
      ].join('\n'),
    )
    chmodSync(pi, 0o755)
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL('../image/pi-login.mjs', import.meta.url))],
      {
        env: { PATH: process.env.PATH, NGERTIIN_AGENT_EXECUTABLE: pi, NGERTIIN_AGENT_HOME: home },
        stdio: ['pipe', 'pipe', 'inherit'],
      },
    )
    const answers = { 'Choose a model provider': 'deepseek', 'DeepSeek API key': 'sk-test' }
    const frames = []
    let pending = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      pending += chunk
      for (let newline; (newline = pending.indexOf('\n')) >= 0;) {
        const frame = JSON.parse(pending.slice(0, newline))
        pending = pending.slice(newline + 1)
        frames.push(frame)
        // Any other question goes unanswered, which ends the sign-in.
        if (frame.message in answers) child.stdin.write(`${answers[frame.message]}\n`)
        else child.stdin.end()
      }
    })
    const code = await new Promise((resolve) => child.once('exit', resolve))
    assert.deepEqual(
      frames.map(({ type, message }) => (message ? `${type}: ${message}` : type)),
      ['choose: Choose a model provider', 'input: DeepSeek API key', 'authenticated'],
    )
    assert.equal(code, 0)
    assert.deepEqual(readJson(join(home, '.pi', 'agent', 'settings.json')), {
      defaultProvider: 'deepseek',
      defaultModel: 'deepseek-v4-pro',
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

const CUSTOM = 'ngertiin-custom'

/** Signs in to a custom endpoint against a stand-in Pi that accepts it and lists its model. */
async function signInCustom(home, baseUrl, model = 'qwen2.5:1.5b') {
  const frames = []
  const calls = []
  const lines = (async function* () {
    yield* [CUSTOM, baseUrl, model, 'sk-local']
  })()
  const run = async (args, agentDir) => {
    calls.push({ args, models: readJson(join(agentDir, 'models.json')) })
    return args[0] === 'auth'
      ? JSON.stringify({ status: 'ready' })
      : `provider model\n${CUSTOM} ${model}\ncustom hand-written\n`
  }
  await runPiLogin({ lines, emit: (frame) => frames.push(frame), home, run })
  return { frames, calls }
}

test('Pi signs in to an OpenAI-compatible endpoint of the user’s own', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    const dir = join(home, '.pi', 'agent')
    mkdirSync(dir, { recursive: true })
    // A provider the user added by hand, even one named `custom`, stays with its key.
    const mine = { baseUrl: 'https://mine.example/v1', api: 'openai-completions' }
    writeFileSync(join(dir, 'models.json'), JSON.stringify({ providers: { custom: mine } }))
    writeFileSync(join(dir, 'auth.json'), JSON.stringify({ custom: { type: 'api_key', key: 'k' } }))
    const { frames, calls } = await signInCustom(home, 'http://localhost:11434/v1')
    assert.deepEqual(
      frames.map(({ type, message }) => (message ? `${type}: ${message}` : type)),
      [
        'choose: Choose a model provider',
        'input: Base URL',
        'input: Model ID',
        'input: API key',
        'authenticated',
      ],
    )
    assert.equal(frames[3].secret, true)
    const provider = {
      name: 'Custom',
      baseUrl: 'http://localhost:11434/v1',
      api: 'openai-completions',
      models: [{ id: 'qwen2.5:1.5b' }],
    }
    // Pi checks the endpoint with it already in its models.json, the key in auth.json only.
    assert.deepEqual(calls[0].args, ['auth', 'check', '--provider', CUSTOM, '--json'])
    assert.deepEqual(calls[0].models.providers[CUSTOM], provider)
    assert.deepEqual(readJson(join(dir, 'models.json')), {
      providers: { custom: mine, [CUSTOM]: provider },
    })
    assert.deepEqual(readJson(join(dir, 'auth.json')), {
      custom: { type: 'api_key', key: 'k' },
      [CUSTOM]: { type: 'api_key', key: 'sk-local' },
    })
    assert.deepEqual(readJson(join(dir, 'settings.json')), {
      defaultProvider: CUSTOM,
      defaultModel: 'qwen2.5:1.5b',
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('the key prompt says when the key would cross the network unencrypted', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    const prompt = async (baseUrl) => (await signInCustom(home, baseUrl)).frames[3].message
    // Another computer over plain http: the key is readable on the way.
    assert.equal(
      await prompt('http://192.168.1.20:8000/v1'),
      'API key (sent unencrypted over http)',
    )
    assert.equal(await prompt('http://models.example/v1'), 'API key (sent unencrypted over http)')
    // Encrypted, or never leaving this computer.
    assert.equal(await prompt('https://models.example/v1'), 'API key')
    assert.equal(await prompt('http://localhost:11434/v1'), 'API key')
    assert.equal(await prompt('http://127.0.0.1:8080/v1'), 'API key')
    assert.equal(await prompt('http://[::1]:8080/v1'), 'API key')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('an endpoint Pi does not accept leaves its models.json as it was', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    const answers = [CUSTOM, 'http://localhost:1/v1', 'm', 'k']
    const { calls, result } = await signIn(answers, { ready: false, home })
    await assert.rejects(result)
    assert.deepEqual(calls[0].args, ['auth', 'check', '--provider', CUSTOM, '--json'])
    assert.equal(existsSync(join(home, '.pi', 'agent', 'models.json')), false)
    // Not a web address: refused before a key is asked for, and nothing is written.
    const other = await signIn([CUSTOM, 'localhost:11434', 'm', 'k'], { home })
    await assert.rejects(other.result)
    assert.deepEqual(
      other.frames.map(({ message }) => message),
      ['Choose a model provider', 'Base URL'],
    )
    assert.equal(existsSync(join(home, '.pi', 'agent', 'models.json')), false)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('a key Pi does not accept leaves the login as it was', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-login-'))
  try {
    const { result } = await signIn(['openai', 'sk-bad'], { ready: false, home })
    await assert.rejects(result)
    assert.equal(existsSync(join(home, '.pi', 'agent', 'auth.json')), false)

    const dir = join(home, '.pi', 'agent')
    writeFileSync(
      join(dir, 'auth.json'),
      JSON.stringify({ anthropic: { type: 'api_key', key: 'k' } }),
    )
    const again = await signIn(['openai', 'sk-bad'], { ready: false, home })
    await assert.rejects(again.result)
    assert.deepEqual(readJson(join(dir, 'auth.json')), {
      anthropic: { type: 'api_key', key: 'k' },
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("a turn's error is read from the session file Pi keeps", () => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-turn-'))
  try {
    const folder = join(dir, 'sessions', '--workspace--')
    mkdirSync(folder, { recursive: true })
    const file = join(folder, '2026-11-15T00-00-00-000Z_abc.jsonl')
    const line = (message) => `${JSON.stringify({ type: 'message', message })}\n`
    writeFileSync(file, line({ role: 'assistant', stopReason: 'error', errorMessage: '429 quota' }))
    assert.equal(piTurnError(dir, 'abc'), '429 quota')
    // A prompt over the model's context: Pi records the error, then edits it out of context.
    const overflow = '400: request (46055 tokens) exceeds the available context size (8192 tokens)'
    writeFileSync(
      file,
      line({ role: 'assistant', stopReason: 'error', errorMessage: overflow }) +
        `${JSON.stringify({ type: 'context_edit', targetId: 'm1', replacement: [] })}\n`,
    )
    assert.equal(piTurnError(dir, 'abc'), overflow)
    // A line Pi is still writing is passed over.
    writeFileSync(
      file,
      line({ role: 'assistant', stopReason: 'error', errorMessage: '429 quota' }) + '{"type":"cont',
    )
    assert.equal(piTurnError(dir, 'abc'), '429 quota')
    writeFileSync(file, line({ role: 'assistant', stopReason: 'stop', content: [] }))
    assert.equal(piTurnError(dir, 'abc'), undefined)
    assert.equal(piTurnError(dir, 'other'), undefined)
    assert.equal(piTurnError(join(dir, 'none'), 'abc'), undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('MCP values reach Pi as they are, never as a variable or a command', () => {
  assert.equal(literal('Bearer abc'), 'Bearer abc')
  assert.equal(literal('a$HOME${PATH}'), 'a$$HOME$${PATH}')
  assert.equal(literal('!rm -rf ~'), '$!rm -rf ~')
  assert.equal(literal('$!x'), '$$!x')
})

test('a provider error shown in the conversation carries no part of a key', () => {
  assert.equal(
    redactKeys('401 Incorrect API key provided: sk-proj-****abcd. You can find your API key'),
    '401 Incorrect API key provided: [redacted]. You can find your API key',
  )
  assert.equal(
    redactKeys('key AIzaSyA1234567890abc and Bearer xyz.123'),
    'key [redacted] and [redacted]',
  )
  assert.equal(
    redactKeys('401 {"type":"authentication_error","message":"invalid x-api-key"}'),
    '401 {"type":"authentication_error","message":"invalid x-api-key"}',
  )
})

test('an org API key reaches Pi only through the proxy, never beside the runtime login', () => {
  const home = mkdtempSync(join(tmpdir(), 'pi-proxy-'))
  try {
    const root = join(home, '.pi', 'agent')
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'auth.json'), JSON.stringify({ anthropic: { type: 'oauth' } }))
    writeFileSync(
      join(root, 'settings.json'),
      JSON.stringify({ defaultProvider: 'deepseek', defaultModel: 'deepseek-chat' }),
    )
    const proxy = 'https://cp.example/internal/llm-proxy'
    const env = (session, extra = {}) =>
      agentEnv(
        'pi',
        { env: { NGERTIIN_SESSION_ID: 'conversation-k', NGERTIIN_TOKEN: 't', ...session } },
        { HOME: home, PATH: '/bin', ...extra },
      )

    const anthropic = env(
      { NGERTIIN_LLM_PROXY_URL: `${proxy}/anthropic-api`, NGERTIIN_LLM_PROXY_TOKEN: 'jwt' },
      { OPENAB_CREDENTIALS_DIR: '/run/creds/abc' },
    )
    const dir = anthropic.PI_CODING_AGENT_DIR
    assert.equal(existsSync(join(dir, 'auth.json')), false)
    assert.deepEqual(readJson(join(dir, 'models.json')), {
      providers: {
        anthropic: {
          baseUrl: `${proxy}/anthropic-api`,
          // Read per request, so the next turn's token replaces this one's.
          apiKey: "!cat '/run/creds/abc/NGERTIIN_LLM_PROXY_TOKEN'",
        },
      },
    })
    assert.equal(readJson(join(dir, 'settings.json')).defaultProvider, 'anthropic')
    assert.equal(readJson(join(dir, 'settings.json')).defaultModel, undefined)

    const openai = env({ NGERTIIN_LLM_PROXY_URL: `${proxy}/openai-api` })
    assert.deepEqual(readJson(join(openai.PI_CODING_AGENT_DIR, 'models.json')).providers.openai, {
      baseUrl: `${proxy}/openai-api/v1`,
      apiKey: '$NGERTIIN_LLM_PROXY_TOKEN',
    })

    const custom = env({
      NGERTIIN_LLM_PROXY_URL: `${proxy}/custom-openai`,
      NGERTIIN_LLM_PROXY_MODELS: 'qwen-coder,llama-4',
    })
    const customDir = custom.PI_CODING_AGENT_DIR
    assert.deepEqual(readJson(join(customDir, 'models.json')).providers['custom-openai'].models, [
      { id: 'qwen-coder' },
      { id: 'llama-4' },
    ])
    assert.equal(readJson(join(customDir, 'settings.json')).defaultModel, 'qwen-coder')

    // Unbound again, the conversation signs in with the runtime's login.
    const signedIn = env({})
    assert.deepEqual(readJson(join(signedIn.PI_CODING_AGENT_DIR, 'auth.json')), {
      anthropic: { type: 'oauth' },
    })
    assert.equal(existsSync(join(signedIn.PI_CODING_AGENT_DIR, 'models.json')), false)
    assert.equal(
      readJson(join(signedIn.PI_CODING_AGENT_DIR, 'settings.json')).defaultProvider,
      'deepseek',
    )
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('pi-acp patch wires native steering and rejects a changed adapter', async () => {
  const { patchAdapter } = await import('../image/pi-acp/patch-adapter.mjs')
  const source = [
    'const updateNotice = buildUpdateNotice();',
    '      protocolVersion: requested === supportedVersion ? requested : supportedVersion,',
    '  async prompt(params) {',
    '  handlePiEvent(ev) {',
    '  async settleTurn() {',
  ].join('\n')
  const patched = patchAdapter(source)

  assert.match(patched, /const updateNotice = null;/)
  assert.match(patched, /_meta: \{ steering: \{ supported: true \} \}/)
  assert.match(patched, /_session\/steering/)
  assert.match(patched, /await settlePiSteering\(this\)/)
  assert.throws(() => patchAdapter('a'), /found 0/)
  assert.throws(() => patchAdapter(source + source), /found 2/)
  assert.throws(() => patchAdapter(source.replace('handlePiEvent', 'other')), /found 0/)
})

test('Pi 1.8 streams only the explicit DM answer with its original tool id', async () => {
  const { piReplyDelta } = await import('../image/pi-acp/patch-adapter.mjs')
  const turn = {}
  const send = (part, now = 0) => {
    const event = { type: 'message_update', assistantMessageEvent: { contentIndex: 1, ...part } }

    piReplyDelta(turn, event, now)
    return event.assistantMessageEvent.toolCall
  }
  const start = (toolName) => send({ type: 'toolcall_start', toolName, id: 'native' })
  const delta = (value, now) => send({ type: 'toolcall_delta', delta: value }, now)

  start('tool_search')
  assert.equal(delta('{"text":"Private'), undefined)
  start('channel_post')
  assert.equal(delta('{"brief":"Private","text":"Unrelated'), undefined)
  start('channel_post')
  assert.equal(delta('{"text":"Hello","text":"Unrelated'), undefined)
  start('channel_post')
  assert.equal(delta('{"text":"Hello","brief":"Private'), undefined)
  start('channel_post')
  assert.equal(delta('{"replyTo":4,"text":"Hello\\'), undefined)
  assert.equal(send({ type: 'toolcall_delta', contentIndex: 0, delta: 'private' }), undefined)
  assert.deepEqual(delta('nWorld'), { id: 'native', name: 'channel_post', arguments: { text: 'Hello\nWorld' } })
  assert.equal(delta('!', 10), undefined)
  assert.equal(delta(' 🙂', 120).arguments.text, 'Hello\nWorld! 🙂')
  const final = { id: 'native', name: 'channel_post', arguments: { text: 'Final', replyTo: 4 } }

  assert.equal(send({ type: 'toolcall_end', toolCall: final }), final)
  assert.equal(delta('more', 500), undefined)
  start('channel_post')
  assert.equal(delta('{"text":"' + 'a'.repeat(2100)).arguments.text.length, 2000)
  assert.equal(delta('more', 500), undefined)
})

function steeringSession() {
  const calls = []
  const session = {
    pendingTurn: {},
    inAgentLoop: true,
    proc: {
      async request(command) {
        calls.push(command.type)
        if (command.type === 'get_state')
          return { success: true, data: { isStreaming: true, pendingMessageCount: 0 } }
        if (command.type === 'steer') {
          session.pendingTurn.queue = { steering: [command.message], followUp: [] }
          return { success: true, data: { disposition: 'queued' } }
        }
        if (command.type === 'clear_queue') return { success: true }
        throw new Error('Unexpected Pi request')
      },
    },
  }

  return { session, calls }
}

const steerParams = { prompt: [{ type: 'text', text: 'A second question' }] }
const convert = ([{ text }]) => ({ message: text, images: [] })

test('Pi steers inside the current loop without a second prompt', async () => {
  const { steerPi, settlePiSteering } = await import('../image/pi-acp/patch-adapter.mjs')
  const { session, calls } = steeringSession()
  const first = steerPi(session, steerParams, convert)

  assert.equal((await steerPi(session, steerParams, convert)).outcome, 'promptRequired')
  assert.deepEqual(await first, { outcome: 'injected' })
  session.pendingTurn.queue = { steering: [], followUp: [] }
  await settlePiSteering(session)
  assert.deepEqual(calls, ['get_state', 'steer'])
  assert.equal((await steerPi(session, steerParams, convert)).outcome, 'promptRequired')
})

test('Pi never steers a missing, idle, changing or cancelled prompt', async () => {
  const { steerPi } = await import('../image/pi-acp/patch-adapter.mjs')
  const { session, calls } = steeringSession()

  for (const target of [
    undefined,
    { ...session, pendingTurn: null },
    { ...session, cancelRequested: true },
    { ...session, inAgentLoop: false },
  ])
    assert.equal((await steerPi(target, steerParams, convert)).outcome, 'promptRequired')
  assert.deepEqual(calls, [])
  const changed = steerPi(session, steerParams, convert)

  session.pendingTurn = {}
  assert.equal((await changed).outcome, 'promptRequired')
  assert.deepEqual(calls, ['get_state'])
})

test('a steer crossing Pi settlement cannot leak into the next user turn', async () => {
  const { steerPi, settlePiSteering } = await import('../image/pi-acp/patch-adapter.mjs')
  const { session, calls } = steeringSession()
  const steering = steerPi(session, steerParams, convert)

  await Promise.resolve()
  await settlePiSteering(session)
  assert.equal((await steering).outcome, 'promptRequired')
  assert.deepEqual(calls, ['get_state', 'steer', 'clear_queue'])
})

test('a steer Pi has already consumed remains accepted across settlement', async () => {
  const { steerPi, settlePiSteering } = await import('../image/pi-acp/patch-adapter.mjs')
  const { session, calls } = steeringSession()
  const steering = steerPi(session, steerParams, convert)

  await Promise.resolve()
  session.pendingTurn.queue = { steering: [], followUp: [] }
  await settlePiSteering(session)
  assert.deepEqual(await steering, { outcome: 'injected' })
  assert.deepEqual(calls, ['get_state', 'steer'])
})

test('Pi leaves idle, busy and incomplete RPC states to the application queue', async () => {
  const { steerPi } = await import('../image/pi-acp/patch-adapter.mjs')

  for (const data of [
    { isStreaming: false, pendingMessageCount: 0 },
    { isStreaming: true, pendingMessageCount: 1 },
    { isStreaming: true },
    undefined,
  ]) {
    const { session } = steeringSession()

    session.proc.request = async ({ type }, { timeoutMs }) => {
      assert.equal(type, 'get_state')
      assert.ok(timeoutMs > 0)
      return { success: true, data }
    }
    assert.equal((await steerPi(session, steerParams, convert)).outcome, 'promptRequired')
  }
})

test('Pi requires a native acknowledgement and releases a refused steer for retry', async () => {
  const { steerPi } = await import('../image/pi-acp/patch-adapter.mjs')
  const { session } = steeringSession()
  const request = session.proc.request
  let response = { success: false }

  session.proc.request = async (command, options) => {
    if (command.type !== 'steer') return request(command)
    assert.ok(options.timeoutMs > 0)
    return response
  }
  assert.equal((await steerPi(session, steerParams, convert)).outcome, 'promptRequired')
  response = { success: true, data: {} }
  await assert.rejects(steerPi(session, steerParams, convert), /Invalid Pi steering/)
  session.proc.request = request
  assert.equal((await steerPi(session, steerParams, convert)).outcome, 'injected')
})

test('Pi settlement never clears another queued instruction', async () => {
  const { settlePiSteering } = await import('../image/pi-acp/patch-adapter.mjs')
  const { session, calls } = steeringSession()

  for (const queue of [
    { steering: ['unrelated'], followUp: [] },
    { steering: ['ours', 'unrelated'], followUp: [] },
    { steering: ['ours'], followUp: ['later'] },
  ]) {
    session.pendingTurn = { steeredMessage: 'ours', queue }
    await settlePiSteering(session)
  }
  assert.deepEqual(calls, [])
})
