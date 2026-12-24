import {
  prefix,
  signInRoutes,
  publicRoutes,
  downloadGroup,
  fileBytesPrefix,
  teamZipExport,
  auditExport,
  routes,
} from './workspace-route-policy'
import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import {
  forgetWorkspaceLogin,
  rememberWorkspaceLogin,
  sessionCookie,
  workspaceAccounts,
} from './workspace-accounts'

export { sessionCookie } from './workspace-accounts'

export function workspaceClient(dispatch: (request: Request) => Response | Promise<Response>) {
  const client = new Hono()

  client.all('*', async (c) => {
    const request = c.req.raw
    const acceptClient = request.headers.get('x-ngertiin-client') === 'workspace'
    const site = request.headers.get('sec-fetch-site')
    const url = new URL(request.url)
    const method = request.method
    const path = url.pathname.slice(prefix.length)
    const isFileBytes = method === 'GET' && path.startsWith(`${fileBytesPrefix}/`)

    if ((!acceptClient && !isFileBytes) || (site && site !== 'same-origin'))
      return c.body(null, 403)
    const target = isFileBytes ? path.slice(fileBytesPrefix.length) : path

    if (isFileBytes && !downloadGroup.test(target)) return c.body(null, 404)
    const startsSession = method === 'POST' && signInRoutes.has(target)
    // Only this renderer route reads the browser cookie. The rest of the
    // upstream API keeps its existing bearer-token authentication.
    const options = {
      httpOnly: true,
      sameSite: 'Strict' as const,
      path: prefix,
      secure: url.protocol === 'https:' || request.headers.get('origin')?.startsWith('https://'),
    }
    const token = getCookie(c, sessionCookie)

    if (
      !startsSession &&
      !publicRoutes.has(`${method} ${target}`) &&
      !routes[method]?.some((route) => route.test(target))
    )
      return (await workspaceAccounts(c, target, dispatch, options, token)) ?? c.body(null, 404)
    const headers = new Headers()

    if (isFileBytes) {
      if (!token) return c.body(null, 401)
      headers.set('x-atlas-file-bytes', url.searchParams.get('mode') === 'zip' ? 'zip' : '1')
      const range = request.headers.get('range')

      if (range) headers.set('range', range)
    }
    const contentType = request.headers.get('content-type')
    const userAgent = request.headers.get('user-agent')
    const accept = request.headers.get('accept')
    const locale = request.headers.get('x-atlas-locale')

    if (contentType) headers.set('content-type', contentType)
    if (userAgent) headers.set('user-agent', userAgent)
    if (accept) headers.set('accept', accept)
    if (locale) headers.set('x-atlas-locale', locale)
    const key = request.headers.get('idempotency-key')

    if (key && method === 'POST' && target.includes('/cloud/access-requests'))
      headers.set('idempotency-key', key)
    const exportTeam = method === 'POST' && teamZipExport.test(target)

    if (
      method === 'POST' &&
      (exportTeam || target === '/teams/migration/preview' || target === '/teams/migration/import')
    ) {
      const account = request.headers.get('x-migration-account')

      if (!account) return c.body(null, 400)
      headers.set('x-migration-account', account)
      for (const key of ['content-length', 'x-migration-sha256', 'x-migration-source-member']) {
        const value = request.headers.get(key)

        if (value && !exportTeam) headers.set(key, value)
      }
    }
    if (token) headers.set('authorization', `Bearer ${token}`)
    headers.set('x-atlas-client', 'Ngertiin workspace')
    url.pathname = target
    const response = await dispatch(
      new Request(url.toString(), { method, headers, body: request.body, signal: request.signal }),
    )

    if (isFileBytes) return response
    c.header('cache-control', 'no-store')

    if (startsSession && response.ok) {
      const session = (await response.json()) as { token?: string; user?: { id: string } }

      if (!session.token || !session.user) return c.body(null, 502)
      await rememberWorkspaceLogin(c, dispatch, options, token, {
        token: session.token,
        user: session.user,
      })

      return c.json(session.user)
    }
    if (
      method === 'DELETE' &&
      target === '/auth/sessions/current' &&
      (response.ok || response.status === 401 || response.status === 404)
    ) {
      forgetWorkspaceLogin(c, options, token)

      return c.body(null, 204)
    }
    c.header('content-type', response.headers.get('content-type') ?? undefined)
    if ((exportTeam || target === auditExport) && response.ok) {
      c.header('content-length', response.headers.get('content-length') ?? undefined)
      c.header('content-disposition', response.headers.get('content-disposition') ?? undefined)
      if (target === auditExport)
        for (const key of ['x-audit-session-count', 'x-audit-event-count', 'x-audit-file-count'])
          c.header(key, response.headers.get(key) ?? undefined)
    }
    if (response.headers.get('content-type')?.startsWith('text/event-stream'))
      c.header('x-accel-buffering', 'no')

    return new Response(response.body, {
      status: response.status,
      headers: c.res.headers,
    })
  })

  return client
}
