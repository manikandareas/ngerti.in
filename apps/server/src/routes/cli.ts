import { config } from '@/config'
import { join } from 'node:path'
import { Hono } from 'hono'

import { latestCliRelease } from '@/lib/claude-code-preview/runtime-release'

type Deps = { latest: typeof latestCliRelease }

/**
 * The newest CLI version as plain text, for `install.sh` and `ngertiin update`.
 * Public: both run before sign-in. They used to ask the GitHub API directly,
 * which rate-limits unauthenticated callers per IP, so shared cloud IPs often
 * got 403 and no version. This answers from the backend's cached release feed.
 */
export function createCliRoutes(deps: Deps = { latest: latestCliRelease }) {
  return new Hono()
  .get('/install', async (c) => {
    const release = await deps.latest()

    if (!release) return c.text('No CLI release is configured on this server.\n', 503)

    return c.text(await Bun.file(new URL('../../../cli/install.sh', import.meta.url)).text(), 200, { 'Content-Type': 'text/x-shellscript; charset=utf-8' })
  })
  .get('/releases/:version/:asset', async (c) => {
    const version = c.req.param('version'), asset = c.req.param('asset')

    if (!config.releases.cliDirectory || version !== config.releases.cliVersion || !/^\d+\.\d+\.\d+$/.test(version) || !/^ngertiin-(?:agent-)?[a-zA-Z0-9_-]+\.tar\.gz(?:\.sha256)?$/.test(asset)) return c.notFound()
    const file = Bun.file(join(config.releases.cliDirectory, version, asset))

    if (!(await file.exists())) return c.notFound()

    return new Response(file, { headers: { 'Content-Type': 'application/octet-stream' } })
  })
  .get('/latest', async (c) => {
    const release = await deps.latest()

    if (!release) return c.text('No CLI release is configured on this server.\n', 503)

    c.header('Cache-Control', 'public, max-age=300')

    return c.text(`${release.version}\n`)
  })
}

export const cliRoutes = createCliRoutes()
