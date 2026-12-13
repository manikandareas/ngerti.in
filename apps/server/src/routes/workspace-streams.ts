import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'

import { AppError } from '@/lib/errors'
import { authenticateToken, getTeamMembership } from '@/lib/identity'
import { requireAuthToken, requireTeamMember } from '@/middleware/auth'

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
  registerRuntimeStreamRoutes(teamScoped, (c, events) => {
    const userId = c.get('userId')
    const teamId = c.get('teamId')
    const sessionId = c.get('sessionId')
    const token = c.get('authToken')
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false

    return {
      ...events,
      onOpen(event, socket) {
        const recheck = async () => {
          const active = await authenticateToken(token)

          if (stopped) return
          const member =
            active &&
            active.user.id === userId &&
            'sessionId' in active &&
            active.sessionId === sessionId &&
            (await getTeamMembership(userId, teamId))

          if (stopped) return
          if (!member) socket.close(1008, 'Workspace access changed')
          else schedule()
        }
        const schedule = () => {
          timer = setTimeout(
            () =>
              void recheck().catch(() => {
                if (!stopped) socket.close(1011, 'Could not verify workspace access')
              }),
            recheckMs,
          )
        }

        schedule()
        events.onOpen?.(event, socket)
      },
      onClose(event, socket) {
        stopped = true
        clearTimeout(timer)
        events.onClose?.(event, socket)
      },
    }
  })

  return teamScoped
}
