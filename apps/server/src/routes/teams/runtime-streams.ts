import { upgradeWebSocket } from 'hono/bun'

import {
  runtimeDesktopEvents,
  runtimeDesktopTarget,
} from '@/lib/claude-code-preview/runtime-desktop'
import { projectBrowserEvents } from '@/lib/agent/projects/browser'
import { expectedWorkspaceQueryInput } from '@/lib/agent/projects/contracts'
import { AppError } from '@/lib/errors'
import {
  runtimeTerminalTarget,
  runtimeTerminalEvents,
} from '@/lib/claude-code-preview/runtime-terminal'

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
  teamScoped.get('/project-browser/:sessionId', async (c) => {
    checkUpgrade(c)
    if (!c.get('sessionId'))
      throw new AppError(401, 'unauthorized', 'An account session is required.')
    const tab = c.req.query('tab')
    const profile = c.req.query('profile')
    const expected = expectedWorkspaceQueryInput.safeParse(c.req.query('expectedWorkspace'))

    if (
      !tab ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(tab) ||
      (profile !== 'private' && profile !== 'task') ||
      !expected.success ||
      !expected.data
    )
      throw new AppError(
        400,
        'invalid_request',
        'Choose a valid Task checkout and preview profile.',
      )
    const events = await projectBrowserEvents(
      { teamId: c.get('teamId'), ownerId: c.get('userId') },
      c.req.param('sessionId'),
      expected.data,
      tab,
      profile,
    )

    return upgradeWebSocket(c as unknown as Context, scope(c, events))
  })
  // The retired generic terminal is not restored; this is scoped to a prepared Task workspace.
  teamScoped.get('/project-terminal/:sessionId', async (c) => {
    checkUpgrade(c)
    const terminalId = c.req.query('terminalId')
    const attach = c.req.query('attach') === '1'
    const shell = c.req.query('shell') ?? 'sh'
    const after = Number(c.req.query('after') ?? 0)

    if (
      (terminalId !== undefined &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          terminalId,
        )) ||
      !['bash', 'sh', 'zsh'].includes(shell) ||
      !Number.isSafeInteger(after) ||
      after < 0 ||
      (attach && !terminalId) ||
      (!attach && after !== 0)
    )
      throw new AppError(400, 'invalid_terminal', 'Invalid terminal session.')
    const rev = c.req.query('projectRevision')
    const projectRevision = rev === undefined ? undefined : Number(rev)

    if (
      projectRevision !== undefined &&
      (!Number.isSafeInteger(projectRevision) || projectRevision < 1)
    )
      throw new AppError(400, 'invalid_request', 'Invalid project revision')
    const actionId = c.req.query('actionId')
    const repository = c.req.query('repository')
    const expectedWorkspace = expectedWorkspaceQueryInput.safeParse(
      c.req.query('expectedWorkspace'),
    )

    if (!expectedWorkspace.success)
      throw new AppError(400, 'invalid_request', 'Invalid workspace binding')
    if (repository && repository.length > 512)
      throw new AppError(400, 'invalid_request', 'Invalid repository')
    if (actionId && actionId.length > 320)
      throw new AppError(400, 'invalid_request', 'Invalid project action')
    const target = await runtimeTerminalTarget(
      c.get('teamId'),
      c.get('userId'),
      c.req.param('sessionId'),
      {
        projectOnly: true,
        projectRevision,
        actionId: attach ? undefined : actionId,
        repository,
        terminalId,
        attach,
        shell,
        after,
        expectedWorkspace: expectedWorkspace.data,
      },
    )

    return upgradeWebSocket(
      c as unknown as Context,
      scope(
        c,
        runtimeTerminalEvents(target, { cols: c.req.query('cols'), rows: c.req.query('rows') }),
      ),
    )
  })
}
