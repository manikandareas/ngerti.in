import { expect, test } from 'bun:test'
import { Hono } from 'hono'
import { websocket } from 'hono/bun'

import { AppError, errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRuntimeDesktop } from '@/lib/test/doubles/runtime-desktop'
import { useRuntimeTerminal } from '@/lib/test/doubles/runtime-terminal'

import type { WSEvents } from 'hono/ws'

const teamId = '0123456789abcdef01234567'
const ownerId = 'fedcba9876543210fedcba98'
const teammateId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const calls: unknown[] = []
let ownerSignedIn = true
let teamActive = true
let closedStreams = 0

useIdentity({
  authenticateToken: async (token) => {
    const id =
      token === 'owner' && ownerSignedIn ? ownerId : token === 'teammate' ? teammateId : null

    return id
      ? ({ user: { id, email: 'fixture@example.test', name: 'Fixture' }, sessionId: id } as never)
      : null
  },
  getTeamMembership: async (_, team) =>
    teamActive && team === teamId ? ({ role: 'EDITOR', team: {} } as never) : null,
})

const echo: WSEvents = {
  onOpen: (_, socket) => {
    socket.send('opened')
  },
  onMessage: (event, socket) => {
    if (typeof event.data !== 'string') throw new Error('Expected a text frame')
    socket.send(event.data)
  },
  onClose: () => {
    closedStreams++
  },
}

useRuntimeDesktop({
  runtimeDesktopTarget: async (team: string, user: string, owner: unknown, display: string) => {
    calls.push(['desktop', team, user, owner, display])
    if (user !== ownerId) throw new AppError(404, 'not_found', 'Conversation desktop not found')

    return { display }
  },
  runtimeDesktopEvents: () => echo,
})
useRuntimeTerminal({
  runtimeTerminalTarget: async (
    team: string,
    user: string,
    sessionId: string,
    options: unknown,
  ) => {
    calls.push(['terminal', team, user, sessionId, options])

    return { sessionId }
  },
  runtimeTerminalEvents: (_target: unknown, size: unknown) => {
    calls.push(size)

    return echo
  },
})

const { workspaceStreams } = await import('./workspace-streams')

test('the browser cookie reaches the upstream stream handler on a real upgrade after origin and Team checks', async () => {
  const app = new Hono()

  app.onError(errorHandler)
  app.route('/_workspace/streams/teams/:teamId', workspaceStreams(15))
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    websocket,
    fetch: (request, server) => app.fetch(request, { server }),
  })
  const origin = server.url.origin
  const path = `/_workspace/streams/teams/${teamId}`
  const headers = { cookie: 'ngertiin_session=owner', origin }

  async function roundTrip(target: string) {
    const url = new URL(`${path}/${target}`, origin)

    url.protocol = 'ws:'
    const socket = new WebSocket(url, { headers })

    try {
      return await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Fixture upgrade timed out')), 1000)

        socket.addEventListener('error', () => {
          clearTimeout(timer)
          reject(new Error('Upgrade failed'))
        })
        socket.addEventListener('message', ({ data }) => {
          if (data === 'opened') socket.send('fixture frame')
          else {
            clearTimeout(timer)
            resolve(data)
          }
        })
      })
    } finally {
      socket.close()
    }
  }

  try {
    const desktop = `${origin}${path}/runtime-desktop/task-1/3`

    expect((await fetch(desktop, { headers: { origin } })).status).toBe(401)
    expect(
      (await fetch(desktop, { headers: { ...headers, origin: 'https://other.example.test' } }))
        .status,
    ).toBe(403)
    expect(
      (await fetch(desktop, { headers: { ...headers, 'sec-fetch-site': 'same-site' } })).status,
    ).toBe(403)
    expect((await fetch(desktop.replace(teamId, 'b'.repeat(24)), { headers })).status).toBe(403)
    expect(calls).toEqual([])
    expect(
      (await fetch(desktop, { headers: { ...headers, cookie: 'ngertiin_session=teammate' } }))
        .status,
    ).toBe(404)
    expect(await roundTrip('runtime-desktop/task-1/3')).toBe('fixture frame')
    expect(await roundTrip('runtime-desktop/runtime/local-fixture/0')).toBe('fixture frame')
    const binding = {
      path: '/workspace',
      workspaceId: 'a'.repeat(64),
      computer: { ownerId: 'owner', deviceId: 'computer' },
    }

    expect(
      await roundTrip(
        'project-terminal/task-1?' +
          new URLSearchParams({
            cols: '80',
            rows: '24',
            expectedWorkspace: JSON.stringify(binding),
          }).toString(),
      ),
    ).toBe('fixture frame')
    expect(calls).toEqual([
      ['desktop', teamId, teammateId, 'task-1', '3'],
      ['desktop', teamId, ownerId, 'task-1', '3'],
      ['desktop', teamId, ownerId, { runtimeId: 'local-fixture' }, '0'],
      [
        'terminal',
        teamId,
        ownerId,
        'task-1',
        {
          projectOnly: true,
          projectRevision: undefined,
          terminalId: undefined,
          attach: false,
          shell: 'sh',
          after: 0,
          actionId: undefined,
          repository: undefined,
          expectedWorkspace: binding,
        },
      ],
      { cols: '80', rows: '24' },
    ])

    const terminalId = crypto.randomUUID()
    const params = new URLSearchParams({
      expectedWorkspace: JSON.stringify(binding),
      terminalId,
      attach: '1',
      after: '42',
      actionId: 'do-not-run-again',
    })

    expect(await roundTrip('project-terminal/task-1?' + params.toString())).toBe('fixture frame')
    expect(calls.at(-2)).toEqual([
      'terminal',
      teamId,
      ownerId,
      'task-1',
      {
        projectOnly: true,
        projectRevision: undefined,
        terminalId,
        attach: true,
        shell: 'sh',
        after: 42,
        actionId: undefined,
        repository: undefined,
        expectedWorkspace: binding,
      },
    ])

    for (const revoke of [
      () => {
        ownerSignedIn = false
      },
      () => {
        teamActive = false
      },
    ]) {
      const socket = new WebSocket(desktop.replace('http:', 'ws:'), { headers })

      try {
        const closed = await new Promise<number>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Stream did not close after revocation')),
            1000,
          )

          socket.addEventListener('open', revoke, { once: true })
          socket.addEventListener(
            'close',
            (event) => {
              clearTimeout(timer)
              resolve(event.code)
            },
            { once: true },
          )
        })

        expect(closed).toBe(1008)
      } finally {
        socket.close()
        ownerSignedIn = true
        teamActive = true
      }
    }
    expect(closedStreams).toBe(6)
  } finally {
    // Bun 1.3.10 can leave stop() pending after the close callbacks have run.
    void server.stop(true)
  }
})
