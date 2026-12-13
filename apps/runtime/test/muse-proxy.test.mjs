import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { museEndpoint } from '../image/muse-msp/proxy.mjs'

const mount = '/internal/llm-proxy/muse-code'

async function fixture(t, respond) {
  const dir = await mkdtemp(join(tmpdir(), 'ngertiin-muse-proxy-'))
  const server = createServer(respond)
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await rm(dir, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const adapter = await museEndpoint({
    NGERTIIN_LLM_PROXY_URL: 'http://127.0.0.1:' + server.address().port + mount,
    OPENAB_CREDENTIALS_DIR: dir,
  })
  t.after(() => adapter.close())

  return {
    origin: new URL(adapter.url).origin,
    authorization: 'Bearer ' + adapter.secret,
    rotate: (token) => writeFile(join(dir, 'NGERTIIN_LLM_PROXY_TOKEN'), token),
  }
}

test('Muse requires a bound proxy for the selected provider', async () => {
  for (const address of [
    undefined,
    'malformed',
    'http://127.0.0.1/internal/llm-proxy/openai-api',
    'https://example.test' + mount + '?connection=other',
    'https://user@example.test' + mount,
  ]) {
    await assert.rejects(
      museEndpoint({ OPENAB_CREDENTIALS_DIR: '/unused', NGERTIIN_LLM_PROXY_URL: address }),
      /active Ngertiin API-key connection/,
    )
  }
})

test('Muse rotates the grant between requests and forwards only the catalog and response stream', async (t) => {
  const calls = []
  const { origin, authorization, rotate } = await fixture(t, async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    calls.push([req.url, req.headers.authorization, req.headers.cookie, body])
    res.writeHead(200, { 'content-type': 'text/event-stream', 'set-cookie': 'fixture=true' })
    res.write('data: part\n\n')
    res.end('data: [DONE]\n\n')
  })
  const headers = { authorization, cookie: 'unrelated=true' }
  await rotate('first')
  assert.equal((await fetch(origin + '/muse-code/models')).status, 403)
  assert.equal((await fetch(origin + '/v1/other', { headers })).status, 403)
  assert.equal((await fetch(origin + '/v1/responses', { headers })).status, 403)
  const models = await fetch(origin + '/muse-code/models', { headers })
  assert.equal(models.status, 200)
  await models.text()
  await rotate('second')
  const reply = await fetch(origin + '/v1/responses', { method: 'POST', headers, body: '{}' })
  assert.equal(reply.headers.get('set-cookie'), null)
  assert.equal(reply.headers.get('content-type'), 'text/event-stream')
  assert.equal(await reply.text(), 'data: part\n\ndata: [DONE]\n\n')
  await rotate('')
  assert.equal((await fetch(origin + '/muse-code/models', { headers })).status, 401)
  assert.deepEqual(calls, [
    [mount + '/muse-code/models', 'Bearer first', undefined, ''],
    [mount + '/v1/responses', 'Bearer second', undefined, '{}'],
  ])
})

test('Muse never follows an upstream redirect carrying the grant', async (t) => {
  const paths = []
  const { origin, authorization, rotate } = await fixture(t, (req, res) => {
    paths.push(req.url)
    res.writeHead(307, { location: '/unexpected' }).end()
  })
  await rotate('test-grant')
  const reply = await fetch(origin + '/muse-code/models', { headers: { authorization } })
  assert.equal(reply.status, 502)
  assert.equal(await reply.text(), '')
  assert.deepEqual(paths, [mount + '/muse-code/models'])
})
