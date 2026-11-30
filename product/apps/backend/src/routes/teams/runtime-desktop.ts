import { z } from 'zod'

import { requestBoxCacheClear } from '@/lib/claude-code-preview/box-clear-caches'
import {
  requestComputerAppUpdate,
  setComputerAutoInstall,
} from '@/lib/claude-code-preview/computer-app-update'
import { openRuntimeDesktop } from '@/lib/claude-code-preview/runtime-desktop'
import { zv } from '@/lib/validate'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export function registerRuntimeDesktopRoutes(teamScoped: Hono<{ Variables: TeamAuthVariables }>) {
  // A computer's own desktop, keyed by its runtime.
  teamScoped.post('/runtime-desktop/runtime/:runtimeId', async (c) =>
    c.json(
      await openRuntimeDesktop(c.get('teamId'), c.get('userId'), {
        runtimeId: c.req.param('runtimeId'),
      }),
    ),
  )

  // The caller's other computer restarts its Ngertiin Desktop into the update it downloaded.
  teamScoped.post('/computers/:deviceId/app-update', async (c) =>
    c.json(
      await requestComputerAppUpdate(c.get('teamId'), c.get('userId'), c.req.param('deviceId')),
    ),
  )

  // Whoever manages a computer turns its automatic updates on or off.
  teamScoped.put(
    '/computers/:deviceId/auto-install',
    zv('json', z.object({ enabled: z.boolean() }).strict()),
    async (c) =>
      c.json(
        await setComputerAutoInstall(
          c.get('teamId'),
          c.get('userId'),
          c.req.param('deviceId'),
          c.req.valid('json').enabled,
        ),
      ),
  )

  // Whoever manages a Box frees its disk of the caches its tools rebuild.
  teamScoped.post('/computers/:deviceId/clear-caches', async (c) =>
    c.json(
      await requestBoxCacheClear(c.get('teamId'), c.req.param('deviceId'), c.get('userId')),
      202,
    ),
  )

  teamScoped.post('/runtime-desktop/:sessionId', async (c) =>
    c.json(await openRuntimeDesktop(c.get('teamId'), c.get('userId'), c.req.param('sessionId'))),
  )

}
