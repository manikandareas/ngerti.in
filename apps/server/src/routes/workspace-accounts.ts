import { deleteCookie, getCookie, setCookie } from 'hono/cookie'

import { SESSION_ABSOLUTE_MS } from '@/lib/identity/sessions'

import type { Context } from 'hono'
import type { CookieOptions } from 'hono/utils/cookie'

export const sessionCookie = 'ngertiin_session'
const accountPrefix = 'ngertiin_account_'
const accountId = /^[A-Za-z0-9_-]{1,128}$/u
const accountsPath = '/auth/accounts'
const accountPath = /^\/auth\/accounts\/([A-Za-z0-9_-]{1,128})$/u
const accountCookieOptions = (options: CookieOptions) => ({ ...options, path: '/_workspace/auth' })
const persistent = (options: CookieOptions) => ({ ...options, maxAge: SESSION_ABSOLUTE_MS / 1000 })

type Dispatch = (request: Request) => Response | Promise<Response>
type User = { id: string }

function accountRequest(c: Context, dispatch: Dispatch, token: string, method = 'GET') {
  const path = method === 'DELETE' ? '/auth/sessions/current' : '/auth/me'

  return dispatch(
    new Request(new URL(path, c.req.url).href, {
      method,
      headers: { authorization: `Bearer ${token}`, 'x-atlas-client': 'Ngertiin workspace' },
      signal: c.req.raw.signal,
    }),
  )
}

const sessionEnded = (response: Response) =>
  response.ok || response.status === 401 || response.status === 404

async function accountUser(response: Response): Promise<User | undefined> {
  if (!response.ok) return undefined
  const user = (await response.json().catch(() => null)) as Partial<User> | null

  return typeof user?.id === 'string' && accountId.test(user.id) ? (user as User) : undefined
}

function parkedAccounts(c: Context) {
  const accounts = new Map<string, string>()

  for (const [name, token] of Object.entries(getCookie(c))) {
    const id = name.slice(accountPrefix.length)

    if (name.startsWith(accountPrefix) && accountId.test(id) && token) accounts.set(id, token)
  }

  return accounts
}

export async function rememberWorkspaceLogin(
  c: Context,
  dispatch: Dispatch,
  options: CookieOptions,
  previous: string | undefined,
  session: { token: string; user: User },
) {
  const cookie = persistent(accountCookieOptions(options))

  if (previous && previous !== session.token) {
    // Also retain the active session from a build that only stored one account.
    const active = await accountUser(await accountRequest(c, dispatch, previous))

    if (active && active.id !== session.user.id)
      setCookie(c, accountPrefix + active.id, previous, cookie)
  }
  setCookie(c, sessionCookie, session.token, persistent(options))
  if (typeof session.user.id === 'string' && accountId.test(session.user.id))
    setCookie(c, accountPrefix + session.user.id, session.token, cookie)
}

export function forgetWorkspaceLogin(
  c: Context,
  options: CookieOptions,
  token: string | undefined,
) {
  for (const [id, saved] of parkedAccounts(c))
    if (saved === token) deleteCookie(c, accountPrefix + id, accountCookieOptions(options))
  deleteCookie(c, sessionCookie, options)
}

export async function workspaceAccounts(
  c: Context,
  target: string,
  dispatch: Dispatch,
  options: CookieOptions,
  token: string | undefined,
): Promise<Response | undefined> {
  const method = c.req.method
  const id = accountPath.exec(target)?.[1]

  if (target !== accountsPath && !id) return undefined
  c.header('cache-control', 'no-store')
  const saved = parkedAccounts(c)
  const cookie = accountCookieOptions(options)

  if (method === 'GET' && target === accountsPath) {
    const active = token && (await accountUser(await accountRequest(c, dispatch, token)))
    const waiting = await Promise.all(
      [...saved].filter(([key]) => key !== (active && active.id)).map(async ([key, parked]) => {
        const user = await accountUser(await accountRequest(c, dispatch, parked))

        return user?.id === key ? { userInfo: user, active: false } : undefined
      }),
    )

    return c.json([
      ...(active ? [{ userInfo: active, active: true }] : []),
      ...waiting.filter((account) => account !== undefined),
    ])
  }
  if (method === 'POST' && id) {
    const parked = saved.get(id)

    if (!parked) return c.json('signInAgain')
    const response = await accountRequest(c, dispatch, parked)

    if (response.status >= 500) return c.body(null, 502)
    const user = await accountUser(response)

    if (user?.id !== id) {
      deleteCookie(c, accountPrefix + id, cookie)

      return c.json('signInAgain')
    }
    setCookie(c, sessionCookie, parked, persistent(options))

    return c.json('switched')
  }
  if (method !== 'DELETE') return c.notFound()

  if (id) {
    const parked = saved.get(id)

    if (
      token &&
      (parked === token || (!parked && (await accountUser(await accountRequest(c, dispatch, token)))?.id === id))
    ) {
      if (!sessionEnded(await accountRequest(c, dispatch, token, 'DELETE')))
        return c.body(null, 502)
      forgetWorkspaceLogin(c, options, token)
    } else if (parked && !sessionEnded(await accountRequest(c, dispatch, parked, 'DELETE'))) {
      return c.body(null, 502)
    }
    deleteCookie(c, accountPrefix + id, cookie)

    return c.body(null, 204)
  }
  const failures = await Promise.all(
    [...saved].filter(([, parked]) => parked !== token).map(async ([key, parked]) => {
      if (!sessionEnded(await accountRequest(c, dispatch, parked, 'DELETE'))) return true
      deleteCookie(c, accountPrefix + key, cookie)

      return false
    }),
  )

  // Keep the active account usable if a parked sign-in could not be ended.
  if (failures.some(Boolean) || (token && !sessionEnded(await accountRequest(c, dispatch, token, 'DELETE'))))
    return c.body(null, 502)
  forgetWorkspaceLogin(c, options, token)

  return c.body(null, 204)
}
