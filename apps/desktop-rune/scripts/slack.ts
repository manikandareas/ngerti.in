// bun --no-env-file scripts/slack.ts [--live]
// Default is fully synthetic. A live Link requires both "start" in this terminal
// and a same-origin form POST. No browser automation or third-party messages.
import { createServer } from 'node:net'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'
import { project } from './composio-project'

const live = process.argv[2] === '--live'
if (process.platform === 'win32' || (process.argv[2] && !live))
  throw Error('Use a Unix host and optionally --live')
const cwd = join(import.meta.dir, '..')
const args = ['cargo', 'test', '--locked', '--offline', '-j', '3', 'slack_consent']
const env = { ...process.env }
delete env.NGERTIIN_COMPOSIO_API_KEY
delete env.COMPOSIO_API_KEY
const build = Bun.spawn([...args, '--no-run'], { cwd, env, stdout: 'ignore', stderr: 'ignore' })
if (await build.exited) throw Error('Rune consent test could not compile')

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
let page: ReturnType<typeof landing> | undefined
let pending: ((link?: string) => void) | undefined
let submitted = false
let closing = false
let verified = false
let cleanup = false
let poll: ReturnType<typeof setTimeout> | undefined
let phase = 'Ready'
const path = '/continue/' + crypto.randomUUID()
const privateHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
}

function landing(send: (command: string) => void) {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 90,
    maxRequestBodySize: 256,
    error: () => new Response(null, { status: 500, headers: privateHeaders }),
    async fetch(req): Promise<Response> {
      const host = '127.0.0.1:' + server.port
      const origin = 'http://' + host
      const deny = () => new Response(null, { status: 403, headers: privateHeaders })
      if (closing || req.headers.get('host') !== host) return deny()
      if (req.method === 'GET' && req.url === origin + '/') {
        const body = submitted
          ? `<p>${phase}</p><p>Return to Ngertiin to check the connection.</p>`
          : `<p>Choose a test workspace and review the permissions in Slack. This test checks the connection and removes it afterward. It will not send any messages or grant access to a Bot.</p>
             <form action="${path}" method="post"><button type="submit">Continue to Slack</button></form>`
        return new Response(
          `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ngertiin · Slack</title>
          <style>:root{color-scheme:light dark}body{font:16px/1.55 system-ui;margin:15vh auto;max-width:440px;padding:24px}small{font-weight:600}h1{font-size:27px;letter-spacing:-.7px;margin:8px 0}button{border:0;border-radius:10px;padding:12px 20px;background:#bd4300;color:white;font:600 15px system-ui;cursor:pointer}p{margin:12px 0 22px}</style>
          <main><small>Ngertiin · Private test</small><h1>Connect Slack</h1>${body}</main></html>`,
          { headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8' } },
        )
      }
      if (
        submitted ||
        req.method !== 'POST' ||
        req.url !== origin + path ||
        req.headers.get('origin') !== origin ||
        (req.headers.has('sec-fetch-site') && req.headers.get('sec-fetch-site') !== 'same-origin')
      )
        return deny()
      submitted = true
      phase = 'Waiting for approval'
      const link = await new Promise<string | undefined>((resolve) => {
        const timer = setTimeout(() => {
          pending?.()
          send('quit')
        }, 70_000)
        pending = (value) => {
          clearTimeout(timer)
          pending = undefined
          resolve(value)
        }
        send('consent')
      })
      if (!link || closing) return deny()
      return new Response(null, {
        status: 303,
        headers: { ...privateHeaders, 'Referrer-Policy': 'no-referrer', Location: link },
      })
    },
  })
  return server
}

// Rune hands the validated Link to a private socket under the fixture's 0700 root.
// Consume only one payload. No URL, account ID, cookie or sign-in code goes to the console.
const bridge = createServer((socket) => {
  if (!pending || closing) return socket.destroy()
  bridge.close()
  let data = ''
  socket.setTimeout(5_000, () => socket.destroy())
  socket.on('error', () => pending?.())
  socket.on('data', (bytes) => {
    if (data.length + bytes.length > 8192) return socket.destroy()
    data += bytes.toString('utf8')
  })
  socket.on('end', () => {
    const url = URL.parse(data)
    const valid =
      url && url.origin === 'https://connect.composio.dev' && !url.username && !url.password
    pending?.(valid ? url.href : undefined)
    data = ''
  })
})

async function synthetic(origin: string) {
  const send = (sender: string) =>
    fetch(origin + path, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin: sender, 'sec-fetch-site': 'same-origin' },
    })
  const page = await fetch(origin)
  if (!(await page.text()).includes('Continue to Slack') || submitted) throw Error()
  if ((await fetch(origin + path)).ok || (await send('http://elsewhere.invalid')).ok || submitted)
    throw Error()
  const result = await send(origin)
  if (
    result.status !== 303 ||
    result.headers.get('location') !== 'https://connect.composio.dev/example' ||
    result.headers.get('referrer-policy') !== 'no-referrer' ||
    (await send(origin)).status !== 403
  )
    throw Error()
  console.log('Verified explicit same-origin, single-use redirect with synthetic provider')
}

try {
  await new Promise<void>((resolve, reject) => {
    bridge.once('error', reject)
    bridge.listen(join(root, 'link.sock'), resolve)
  })
  const fixture = await backend(
    root,
    children,
    undefined,
    undefined,
    live ? await project() : 'synthetic',
  )
  const test = Bun.spawn([...args, '--', '--ignored', '--nocapture'], {
    cwd,
    env: { ...env, NGERTIIN_RUNE_FIXTURE: root, NGERTIIN_RUNE_SLACK: 'consent' },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'ignore',
  })
  children.push(test)
  const send = (text: string) => {
    if (test.exitCode === null) test.stdin.write(text + '\n')
  }
  const stop = () => {
    if (closing) return
    closing = true
    pending?.()
    send('quit')
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const start = () => {
    if (page || closing) return
    page = landing(send)
    const origin = 'http://127.0.0.1:' + page.port
    if (live) console.log(origin + '/')
    else void synthetic(origin).catch(stop)
  }
  async function interactive() {
    for await (const input of console) {
      const cmd = input.trim()
      if (cmd === 'quit' || cmd === 'revoke') return stop()
      if (cmd === 'start') start()
      else if (submitted && !pending && ['status', 'refresh', 'finish'].includes(cmd)) send(cmd)
      else console.log(submitted ? 'Use status, refresh, finish or revoke.' : 'Use start or quit.')
    }
    stop()
  }
  const decoder = new TextDecoder()
  let rest = ''
  for await (const chunk of test.stdout) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n')
    rest = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (line.endsWith('inbox owner@example.test'))
        send(await fixture.readCode('owner@example.test'))
      if (line === 'slack ready') {
        console.log('Ready. Use start to open a local approval page. No Link created yet.')
        if (live) void interactive().catch(stop)
        else start()
      }
      if (line === 'slack pending' || line === 'slack unknown') {
        // Listing personal connections checks the provider. Never repeat the Link request.
        if (!poll) console.log('Waiting for Slack approval. Use revoke to cancel.')
        clearTimeout(poll)
        poll = setTimeout(() => send('status'), live ? 15_000 : 500)
      }
      if (line === 'slack active') {
        phase = 'Connected'
        verified = true
        console.log('Active. Rune verified the new personal Slack connection. No messages sent.')
        clearTimeout(poll)
        send('revoke')
      }
      if (line === 'slack expired')
        console.log('Consent window ended. Removing the test connection.')
      if (line === 'slack revoked' || line === 'slack unused') {
        cleanup = true
        console.log(
          line === 'slack revoked' ? 'Verified test connection removed.' : 'No connection created.',
        )
      }
    }
  }
  test.stdin.end()
  if ((await test.exited) || !cleanup || (!live && !verified)) throw Error()
} catch {
  console.error(
    submitted && !cleanup
      ? 'Test ended without verified removal.'
      : 'The private consent check did not complete.',
  )
  process.exitCode = 1
} finally {
  closing = true
  clearTimeout(poll)
  pending?.()
  page?.stop(true)
  if (bridge.listening) bridge.close()
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
process.exit(process.exitCode || 0)
