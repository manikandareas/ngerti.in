import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'

import chat from '../image/pi-chat.mjs'
import { agentEnv } from '../image/acp-shim.mjs'
import { writePiMcpServers } from '../image/pi-session.mjs'

const channelId = 'c482c2ee-19c8-45eb-a5d9-e4d8e263f074'
const post = { channelId, dmPostIndices: [7], posted: true, messageId: 'answer' }

function session(t, dm = channelId) {
  const before = process.env.NGERTIIN_BOT_DM
  t.after(() => {
    if (before === undefined) delete process.env.NGERTIIN_BOT_DM
    else process.env.NGERTIIN_BOT_DM = before
  })
  process.env.NGERTIIN_BOT_DM = dm
  const tools = {}
  const events = {}

  chat({
    on: (name, cb) => {
      events[name] = cb
    },
    registerTool: (tool) => {
      tools[tool.name] = tool
    },
  })

  const calls = []
  const signal = new AbortController().signal
  const run = (tool, args, receipt, isError = false) =>
    tools[tool].execute('call', args, signal, undefined, {
      async executeTool(name, input, options) {
        assert.equal(options.signal, signal)
        assert.ok(tools[tool].reachesTools().includes(name))
        calls.push({ name, input })

        return { isError, result: { structuredContent: { structuredContent: receipt } } }
      },
    })

  return { tools, events, calls, run }
}

test('only a scoped Pi DM uses the compact loadout and still mounts both MCP servers', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'pi-chat-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const servers = ['ngertiin-tools', 'ngertiin-credentials'].map((name) => ({
    name,
    url: 'https://example.test',
  }))
  for (const dm of [channelId, undefined, '../other']) {
    const env = agentEnv(
      'pi',
      { env: { NGERTIIN_SESSION_ID: 'bot', NGERTIIN_BOT_DM: dm } },
      { HOME: home },
    )
    const dir = env.PI_CODING_AGENT_DIR
    const json = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'))

    writePiMcpServers(dir, servers, env.NGERTIIN_BOT_DM)
    const { mcpServers } = json('mcp.json')

    assert.equal(Object.keys(mcpServers).length, 2)
    assert.equal(
      Boolean(json('settings.json').extensions?.[0]?.endsWith('pi-chat.mjs')),
      dm === channelId,
    )
    assert.equal(Boolean(mcpServers['ngertiin-tools'].toolExposure), dm !== channelId)
  }
  assert.deepEqual(session(t, 'invalid').tools, {})
})

function configure(t, changes) {
  for (const [name, value] of Object.entries(changes)) {
    const previous = process.env[name]
    t.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
    process.env[name] = value
  }
}

test('only the negotiated customer proxy receives a compressed body and model options stay intact', (t) => {
  const { events } = session(t)
  const baseUrl = 'http://example.test/internal/llm-proxy/custom-openai'
  const model = { provider: 'custom-openai', id: 'selected', baseUrl }
  const payload = {
    model: model.id,
    stream: true,
    reasoning_effort: 'high',
    temperature: 0.3,
    messages: [{ role: 'user', content: 'Testing. '.repeat(4500) }],
  }
  const encode = events.before_provider_request

  configure(t, { NGERTIIN_LLM_PROXY_URL: baseUrl })
  assert.equal(encode({ payload }, { model }), undefined)
  configure(t, { NGERTIIN_LLM_PROXY_ENCODING: 'gzip-json-v1' })
  const outgoing = encode({ payload }, { model })
  assert.equal(outgoing.stream, true)
  assert.equal(outgoing.model, payload.model)
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(outgoing.ngertiinGzip, 'base64'))), payload)
  assert.equal(
    encode({ payload }, { model: { ...model, baseUrl: 'https://other.example' } }),
    undefined,
  )
  assert.equal(encode({ payload: { ...payload, messages: [] } }, { model }), undefined)
  assert.equal(encode({ payload: { ...payload, stream: false } }, { model }), undefined)
  const managed = baseUrl.replace('proxy/', 'proxy/managed/')
  configure(t, { NGERTIIN_LLM_PROXY_URL: managed })
  assert.equal(encode({ payload }, { model: { ...model, baseUrl: managed } }), undefined)
})

test('a bound worker reports through the real tool and still owes its visible answer', async (t) => {
  configure(t, { NGERTIIN_SESSION_ID: channelId, NGERTIIN_BOT_WORK: channelId })
  const { tools, run, calls } = session(t, '')
  assert.deepEqual(Object.keys(tools), ['report_task'])
  const report = { report_id: 'one', status: 'done', summary: 'Verified result' }

  assert.equal((await run('report_task', report, { delivery: 'queued' })).terminate, false)
  assert.equal(calls[0].name, 'mcp__ngertiin_tools__report_task')
  assert.equal(calls[0].input.summary, report.summary)
  configure(t, { NGERTIIN_SESSION_ID: 'another' })
  assert.deepEqual(session(t, '').tools, {})
})

test('a short handoff uses a stable key, with separate briefs for distinct outcomes', async (t) => {
  const { calls, run } = session(t)
  const args = { originPostIndex: 7, title: 'Review', acknowledgement: 'I’ll review the changes.' }
  const receipt = {
    channelId,
    dmPostIndices: [7],
    threadId: 'worker',
    messageId: 'accepted',
    status: 'started',
  }

  assert.equal((await run('create_thread', args, receipt)).terminate, true)
  assert.equal(calls[0].input.useOwnerPost, true)
  assert.equal(calls[0].input.acknowledgement, args.acknowledgement)
  assert.ok(!calls[0].input.prompt.includes(args.acknowledgement))
  await assert.rejects(async () => run('create_thread', { ...args, part: 2 }, receipt), /brief/)
  assert.equal(calls.length, 1)
})

test('only a successful final post for this DM may skip the next inference', async (t) => {
  const { run, calls } = session(t)
  const reply = { text: '323', replyTo: 7 }

  assert.equal((await run('channel_post', reply, post, true)).terminate, false)
  for (const receipt of [
    undefined,
    {},
    { ...post, posted: false },
    { ...post, channelId: 'other' },
    { ...post, dmPostIndices: [8] },
  ])
    assert.equal((await run('channel_post', reply, receipt)).terminate, false)
  assert.equal((await run('channel_post', { ...reply, more: true }, post)).terminate, false)
  assert.equal((await run('channel_post', reply, post)).terminate, true)
  assert.deepEqual(calls.at(-1), {
    name: 'mcp__ngertiin_tools__channel_post',
    input: { ...reply, channelId, label: 'Reply' },
  })
  assert.equal(
    (await run('channel_post', { text: 'Result' }, { ...post, dmPostIndices: [] })).terminate,
    true,
  )
})

test('a handoff is idempotent and leaves another admitted question open', async (t) => {
  const { run, calls, events } = session(t)
  const work = { originPostIndex: 7, title: 'Review', brief: 'Check the two timestamps.' }
  const receipt = {
    channelId,
    dmPostIndices: [7, 9],
    threadId: 'worker',
    messageId: 'accepted',
    status: 'queued',
  }

  assert.equal((await run('create_thread', work, receipt)).terminate, false)
  await run('create_thread', work, receipt)
  assert.deepEqual(calls[0], calls[1])
  assert.equal(calls[0].input.originPostIndex, 7)
  assert.match(calls[0].input.prompt, /report_task/)
  const next = { text: '323', replyTo: 9 }
  const both = { ...post, dmPostIndices: [7, 9] }

  assert.equal((await run('channel_post', next, both)).terminate, true)
  events.agent_start()
  assert.equal((await run('channel_post', next, both)).terminate, false)
  assert.equal((await run('create_thread', { ...work, part: 2 }, receipt)).terminate, true)
  assert.notEqual(calls.at(-1).input.requestId, calls[0].input.requestId)
})
