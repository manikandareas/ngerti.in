import { upgradeWebSocket } from 'hono/bun'

import {
  runtimeDesktopEvents,
  runtimeDesktopTarget,
} from '@/lib/claude-code-preview/runtime-desktop'
import {
  runtimeTerminalEvents,
  runtimeTerminalTarget,
} from '@/lib/claude-code-preview/runtime-terminal'
import { AppError } from '@/lib/errors'

import type { DesktopOwner } from '@/lib/claude-code-preview/runtime-desktop'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'
import type { WSEvents } from 'hono/ws'

type RuntimeContext = Context<{ Variables: TeamAuthVariables }>

function checkUpgrade(c: RuntimeContext) {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket')
    throw new AppError(426, 'upgrade_required', 'Connect with a WebSocket')
}

export function registerRuntimeStreamRoutes(
  teamScoped: Hono<{ Variables: TeamAuthVariables }>,
  scope = (_c: RuntimeContext, events: WSEvents) => events,
) {
  const streamDesktop = async (c: RuntimeContext, owner: DesktopOwner, display: string) => {
    const target = await runtimeDesktopTarget(c.get('teamId'), c.get('userId'), owner, display)

    checkUpgrade(c)
    return upgradeWebSocket(c as unknown as Context, scope(c, runtimeDesktopEvents(target)))
  }

  teamScoped.get('/runtime-desktop/runtime/:runtimeId/:display', (c) =>
    streamDesktop(c, { runtimeId: c.req.param('runtimeId') }, c.req.param('display')),
  )
  teamScoped.get('/runtime-desktop/:sessionId/:display', (c) =>
    streamDesktop(c, c.req.param('sessionId'), c.req.param('display')),
  )
  teamScoped.get('/runtime-terminal/:sessionId', async (c) => {
    const target = await runtimeTerminalTarget(
      c.get('teamId'),
      c.get('userId'),
      c.req.param('sessionId'),
    )

    checkUpgrade(c)
    return upgradeWebSocket(
      c as unknown as Context,
      scope(
        c,
        runtimeTerminalEvents(target, { cols: c.req.query('cols'), rows: c.req.query('rows') }),
      ),
    )
  })
}
