import { resolve } from 'node:path'

import { config } from '@/config'
import { flushDirectoryWrites } from '@/lib/agent/directory'
import { cloudTransaction, prepareCloudStorage } from '@/lib/billing/storage'
import { firstOwnerEmail } from '@/lib/cloud-admin/bootstrap'
import { currentOwner, provisionOwner } from '@/lib/cloud-admin/identity'
import { startOwnerAlerts } from '@/lib/cloud-admin/owner-alerts'
import { ownerApi } from '@/lib/cloud-admin/router'
import { privateConfig } from '@/lib/cloud-admin/settings'
import { preparePrivateStorage } from '@/lib/cloud-admin/store'
import { closeDb, connectDb } from '@/lib/db'
import { assertCloudConfig } from '@/lib/instance/cloud'

const root = resolve(import.meta.dir, '../../admin/dist')
const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

async function main() {
  const mode = process.argv[2]

  assertCloudConfig(config)
  if (mode === 'request-email' || mode === 'verify-email') {
    if (mode === 'verify-email' && process.stdin.isTTY) throw new Error('Use protected input')
    const email = process.env.NGERTIIN_CLOUD_SETUP_EMAIL ?? ''
    const code = mode === 'verify-email' ? (await Bun.stdin.text()).trim() : undefined

    await connectDb()
    const id = await firstOwnerEmail(email, code)

    if (id) {
      await flushDirectoryWrites(5_000)
      process.stdout.write(id + '\n')
    }
    await closeDb()

    return
  }
  if (!['setup', 'serve'].includes(mode ?? '')) throw new Error('Invalid mode')
  const { host, port } = privateConfig()

  await connectDb()
  await prepareCloudStorage()
  await preparePrivateStorage()
  if (mode === 'setup') {
    // Never take a password on argv, in an environment file or in a public form.
    if (process.stdin.isTTY || process.stdout.isTTY)
      throw new Error('Use protected input and output files')
    const value = await provisionOwner((await Bun.stdin.text()).replace(/\r?\n$/, ''))

    process.stdout.write(`${JSON.stringify(value)}\n`)
    await closeDb()

    return
  }
  await cloudTransaction((tx) => currentOwner(tx))
  if (!(await Bun.file(resolve(root, 'index.html')).exists()))
    throw new Error('Build the dashboard first')
  const server = Bun.serve({
    hostname: '127.0.0.1',
    // One listener per origin. Never distribute sign-ins across instances.
    reusePort: false,
    port,
    maxRequestBodySize: 16384,
    development: false,
    async fetch(request) {
      const url = new URL(request.url)
      const miss = () => new Response(null, { status: 404, headers })

      if (request.headers.get('host') !== host) return miss()
      if (url.pathname.startsWith('/api/')) {
        const response = await ownerApi.fetch(request)

        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value)

        return response
      }
      if (request.method !== 'GET' || url.search) return miss()
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)

      if (
        file !== 'index.html' &&
        file !== 'favicon.svg' &&
        !/^assets\/[a-zA-Z0-9_-]+\.(js|css|svg|woff2)$/.test(file)
      )
        return miss()
      const asset = Bun.file(resolve(root, file))

      return (await asset.exists()) ? new Response(asset, { headers }) : miss()
    },
    error: () => new Response(null, { status: 503, headers }),
  })
  const stopAlerts = startOwnerAlerts()
  const stop = async () => {
    await stopAlerts?.()
    await server.stop()
    await closeDb()
  }

  process.once('SIGINT', () => void stop())
  process.once('SIGTERM', () => void stop())
  process.stderr.write(`Ngertiin Admin listening on loopback port ${port}\n`)
}

try {
  await main()
} catch {
  process.stderr.write(
    'Admin unavailable. Check private configuration, owner, storage, dashboard build and setup redirection.\n',
  )
  await closeDb()
  process.exitCode = 1
}
