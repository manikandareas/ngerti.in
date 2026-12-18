// Run from apps/server with bun scripts/acme-hr-demo.ts on a development Mac.
// Local demonstration only. The browser never receives the native fixture's URL or session.
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const path = '/' + randomUUID()
let busy = false
const demo = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  idleTimeout: 120,
  async fetch(req, server): Promise<Response> {
    const url = new URL(req.url)
    const origin = server.url.origin
    if (url.origin !== origin || url.pathname !== path) return new Response(null, { status: 404 })
    const headers = {
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'",
    }
    if (req.method === 'GET')
      return new Response(Bun.file(join(import.meta.dir, 'acme-hr.html')), { headers })
    if (
      req.method !== 'POST' ||
      req.headers.get('origin') !== origin ||
      req.headers.get('x-acme-demo') !== 'run' ||
      busy
    )
      return new Response(null, { status: 403 })
    busy = true
    try {
      const child = Bun.spawn(
        [
          process.execPath,
          '--env-file=../../.env',
          'scripts/probe-website-native.ts',
          '--demo-report',
        ],
        {
          cwd: join(import.meta.dir, '..'),
          stdout: 'pipe',
          stderr: 'inherit',
        },
      )
      const output = await new Response(child.stdout).text()
      const match = output.match(/^ACME_REPORT (.+)$/m)
      if ((await child.exited) !== 0 || !match?.[1]) throw new Error('Native check failed')
      const { year, month, presentDays, absentDays } = JSON.parse(match[1])
      console.log('Native fixture completed and cleaned up.')
      return Response.json({ year, month, presentDays, absentDays }, { headers })
    } catch {
      return new Response(null, { status: 502 })
    } finally {
      busy = false
    }
  },
})
console.log(String(demo.url.origin) + path)
