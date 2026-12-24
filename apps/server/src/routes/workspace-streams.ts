import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'

import { AppError } from '@/lib/errors'
import { requireAuthToken, requireTeamMember } from '@/middleware/auth'

import { runtimeStreamScope } from './teams/runtime-stream-scope'
import { registerRuntimeStreamRoutes } from './teams/runtime-streams'
import { sessionCookie } from './workspace-client'

import type { TeamAuthVariables } from '@/middleware/auth'

export function workspaceStreams(recheckMs = 30_000) {
  const teamScoped = new Hono<{ Variables: TeamAuthVariables }>()

  teamScoped.use('*', (c, next) => {
    const token = getCookie(c, sessionCookie)

    if (!token) throw new AppError(401, 'unauthorized', 'Sign in to open a runtime stream')
    const origin = c.req.header('origin')
    const site = c.req.header('sec-fetch-site')
    const request = new URL(c.req.url)
    // TLS terminators can give the backend HTTP while preserving the public Host.
    const secureOrigin = `https://${request.host}`

    if ((site && site !== 'same-origin') || (origin !== request.origin && origin !== secureOrigin))
      throw new AppError(403, 'forbidden', 'Runtime streams must use the workspace origin')

    return requireAuthToken(
      c,
      async () => {
        if (!c.get('sessionId'))
          throw new AppError(401, 'unauthorized', 'A workspace session is required')
        await next()
      },
      token,
    )
  })
  teamScoped.use('*', requireTeamMember())
  registerRuntimeStreamRoutes(teamScoped, (c, events) => runtimeStreamScope(c, events, recheckMs))

  return teamScoped
}
