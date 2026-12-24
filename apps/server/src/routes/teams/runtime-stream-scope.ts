import { membershipEpoch, onRemoval } from '@/lib/entitlements/membership'
import { AppError } from '@/lib/errors'
import { authenticateToken, getTeamMembership } from '@/lib/identity'
import { isCloud } from '@/lib/instance/cloud'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'
import type { WSEvents } from 'hono/ws'

export function runtimeStreamScope(
  c: Context<{ Variables: TeamAuthVariables }>,
  events: WSEvents,
  recheckMs = 30_000,
): WSEvents {
  const userId = c.get('userId')
  const teamId = c.get('teamId')
  const sessionId = c.get('sessionId')
  const token = c.get('authToken')
  const admitted = Date.now()
  const cloud = isCloud()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let unsubscribe: (() => void) | undefined

  if (!sessionId) throw new AppError(401, 'unauthorized', 'A workspace session is required')

  async function authorized() {
    const active = await authenticateToken(token)

    if (!active || active.user.id !== userId || active.sessionId !== sessionId) return false
    if (!cloud) return Boolean(await getTeamMembership(userId, teamId))
    const epoch = await membershipEpoch(teamId, userId)

    return epoch !== null && epoch <= admitted
  }

  function stop() {
    stopped = true
    clearTimeout(timer)
    unsubscribe?.()
  }

  return {
    ...events,
    onOpen(event, socket) {
      function close(code: number) {
        if (stopped) return
        stop()
        socket.close(code, 'Workspace access changed')
      }
      const recheck = async () => {
        const member = await authorized()

        if (stopped) return
        if (!member) close(1008)
        else schedule()
      }
      const schedule = () => {
        timer = setTimeout(
          () =>
            void recheck().catch(() => {
              close(1011)
            }),
          cloud ? Math.min(5000, recheckMs) : recheckMs,
        )
      }

      if (cloud) {
        unsubscribe = onRemoval(teamId, userId, () => {
          close(1008)
        })
        void recheck().catch(() => {
          close(1011)
        })
      } else schedule()
      events.onOpen?.(event, socket)
    },
    onMessage(event, socket) {
      if (!stopped) events.onMessage?.(event, socket)
    },
    onClose(event, socket) {
      stop()
      events.onClose?.(event, socket)
    },
  }
}
