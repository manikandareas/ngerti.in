// Muse resolves its model catalog from the root of the endpoint and Responses
// from /v1. Keep both behind the same grant. Only a random, local capability
// reaches Muse; OpenAB rotates the run credential before each prompt.
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

export async function museEndpoint(env) {
  const endpoint = URL.parse(env.NGERTIIN_LLM_PROXY_URL)
  const dir = env.OPENAB_CREDENTIALS_DIR
  if (
    !dir ||
    !endpoint ||
    !['http:', 'https:'].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !endpoint.pathname.endsWith('/internal/llm-proxy/muse-code')
  )
    throw new Error('Muse Code requires an active Ngertiin API-key connection.')

  const secret = randomBytes(32).toString('hex')
  const server = createServer(async (request, response) => {
    if (
      request.headers.authorization !== 'Bearer ' + secret ||
      !(
        (request.method === 'GET' && request.url === '/muse-code/models') ||
        (request.method === 'POST' && request.url === '/v1/responses')
      )
    ) {
      response.writeHead(403).end()
      return
    }
    const abort = new AbortController()
    response.once('close', () => abort.abort())
    try {
      const token = (await readFile(join(dir, 'NGERTIIN_LLM_PROXY_TOKEN'), 'utf8')).trim()
      if (!token) {
        response.writeHead(401).end()
        return
      }
      const headers = new Headers({ authorization: 'Bearer ' + token })
      for (const name of ['content-type', 'accept', 'x-client-id']) {
        const value = request.headers[name]
        if (value) headers.set(name, value)
      }
      const upstream = await fetch(endpoint.href + request.url, {
        method: request.method,
        headers,
        ...(request.method === 'POST' ? { body: request, duplex: 'half' } : {}),
        signal: abort.signal,
        redirect: 'error',
      })
      for (const name of ['content-type', 'retry-after']) {
        const value = upstream.headers.get(name)
        if (value) response.setHeader(name, value)
      }
      response.writeHead(upstream.status)
      if (upstream.body) await pipeline(upstream.body, response)
      else response.end()
    } catch {
      if (response.headersSent) response.destroy()
      else response.writeHead(502).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    secret,
    url: 'http://127.0.0.1:' + server.address().port + '/v1',
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
