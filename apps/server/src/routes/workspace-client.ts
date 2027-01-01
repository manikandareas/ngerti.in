import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'

import {
  forgetWorkspaceLogin,
  rememberWorkspaceLogin,
  sessionCookie,
  workspaceAccounts,
} from './workspace-accounts'
import {
  prefix,
  signInRoutes,
  publicRoutes,
  desktopSecurityRoute,
  downloadGroup,
  fileBytesPrefix,
  teamZipExport,
  auditExport,
  routes,
} from './workspace-route-policy'

import type { Context } from 'hono'

export { sessionCookie } from './workspace-accounts'

const contentType = 'content-type'

function workspaceTarget(request: Request) {
  const acceptClient = request.headers.get('x-ngertiin-client') === 'workspace'
  const site = request.headers.get('sec-fetch-site')
  const url = new URL(request.url)
  const method = request.method
  const path = url.pathname.slice(prefix.length)
  const isFileBytes = method === 'GET' && path.startsWith(`${fileBytesPrefix}/`)

  // The system-browser exchange has its own client. Browser requests stay
  // outside the native redemption route even when they send a client header.
  // The upstream always verifies the handle, PKCE verifier and one-use code.
  const nativeReturn =
    method === 'POST' &&
    path === '/auth/native/session/redeem' &&
    request.headers.get('x-ngertiin-client') === 'desktop-login' &&
    request.headers.get(contentType) === 'application/json' &&
    !site &&
    !request.headers.has('origin') &&
    !request.headers.has('referer')

  if ((!acceptClient && !nativeReturn && !isFileBytes) || (site && site !== 'same-origin'))
    return { status: 403 as const }
  const target = isFileBytes ? path.slice(fileBytesPrefix.length) : path

  if (isFileBytes && !downloadGroup.test(target)) return { status: 404 as const }
  const exportTeam = method === 'POST' && teamZipExport.test(target)

  return { url, method, target, isFileBytes, exportTeam, nativeReturn }
}

type WorkspaceTarget = Extract<ReturnType<typeof workspaceTarget>, { target: string }>

function allowed(method: string, target: string) {
  return (
    publicRoutes.has(`${method} ${target}`) || routes[method]?.some((route) => route.test(target))
  )
}

function copyHeaders(request: Request, headers: Headers, names: string[]) {
  for (const name of names) {
    const value = request.headers.get(name)

    if (value) headers.set(name, value)
  }
}

function upstreamHeaders(
  request: Request,
  { url, method, target, isFileBytes, exportTeam }: WorkspaceTarget,
  token?: string,
) {
  const headers = new Headers()

  if (isFileBytes) {
    if (!token) return { status: 401 as const }
    headers.set('x-atlas-file-bytes', url.searchParams.get('mode') === 'zip' ? 'zip' : '1')
    copyHeaders(request, headers, ['range'])
  }
  copyHeaders(request, headers, [contentType, 'user-agent', 'accept', 'x-atlas-locale'])
  const key = request.headers.get('idempotency-key')

  if (key && method === 'POST' && /^\/teams\/[a-f0-9]{24}\/cloud\//u.test(target))
    headers.set('idempotency-key', key)
  if (
    method === 'POST' &&
    (exportTeam || target === '/teams/migration/preview' || target === '/teams/migration/import')
  ) {
    const account = request.headers.get('x-migration-account')

    if (!account) return { status: 400 as const }
    headers.set('x-migration-account', account)
    if (!exportTeam)
      copyHeaders(request, headers, [
        'content-length',
        'x-migration-sha256',
        'x-migration-source-member',
      ])
  }
  if (token) headers.set('authorization', `Bearer ${token}`)
  headers.set('x-atlas-client', 'Ngertiin workspace')

  return { headers }
}

function endsSession({ method, target }: WorkspaceTarget, response: Response) {
  return (
    method === 'DELETE' &&
    target === '/auth/sessions/current' &&
    (response.ok || response.status === 401 || response.status === 404)
  )
}

function workspaceResponse(
  c: Context,
  response: Response,
  { target, exportTeam }: WorkspaceTarget,
) {
  c.header(contentType, response.headers.get(contentType) ?? undefined)
  const privateDownload = target.includes('/cloud/exports/') && target.endsWith('/download')

  if (target.includes('/cloud/')) c.header('Cache-Control', 'private, no-store')
  if ((exportTeam || target === auditExport || privateDownload) && response.ok) {
    c.header('content-length', response.headers.get('content-length') ?? undefined)
    c.header('content-disposition', response.headers.get('content-disposition') ?? undefined)
    if (target === auditExport)
      for (const key of ['x-audit-session-count', 'x-audit-event-count', 'x-audit-file-count'])
        c.header(key, response.headers.get(key) ?? undefined)
  }
  if (response.headers.get(contentType)?.startsWith('text/event-stream'))
    c.header('x-accel-buffering', 'no')

  return new Response(response.body, {
    status: response.status,
    headers: c.res.headers,
  })
}

export function workspaceClient(dispatch: (request: Request) => Response | Promise<Response>) {
  const client = new Hono()

  client.all('*', async (c) => {
    const request = c.req.raw
    const route = workspaceTarget(request)

    if (route.status) return c.body(null, route.status)
    const { url, method, target, isFileBytes } = route
    const startsSession = route.nativeReturn || (method === 'POST' && signInRoutes.has(target))
    // Only this renderer route reads the browser cookie. The rest of the
    // upstream API keeps its existing bearer-token authentication.
    const options = {
      httpOnly: true,
      sameSite: 'Strict' as const,
      path: prefix,
      secure: url.protocol === 'https:' || request.headers.get('origin')?.startsWith('https://'),
    }
    const token = getCookie(c, sessionCookie)

    const managingSecurity = desktopSecurityRoute(method, target)
    if (managingSecurity) {
      // This path receives setup keys and one-time recovery codes. A browser page
      // cannot opt into it, even on the same origin with the workspace header.
      if (
        request.headers.has('sec-fetch-site') ||
        request.headers.has('origin') ||
        request.headers.has('referer') ||
        (method !== 'GET' && request.headers.get(contentType) !== 'application/json')
      )
        return c.body(null, 403)
      if (!token) return c.body(null, 401)
    }

    if (!startsSession && !managingSecurity && !allowed(method, target))
      return (await workspaceAccounts(c, target, dispatch, options, token)) ?? c.body(null, 404)
    const upstream = upstreamHeaders(request, route, token)

    if (upstream.status) return c.body(null, upstream.status)
    url.pathname = target
    const response = await dispatch(
      new Request(url.toString(), {
        method,
        headers: upstream.headers,
        body: request.body,
        signal: request.signal,
      }),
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
    if (endsSession(route, response)) {
      forgetWorkspaceLogin(c, options, token)

      return c.body(null, 204)
    }

    return workspaceResponse(c, response, route)
  })

  return client
}
