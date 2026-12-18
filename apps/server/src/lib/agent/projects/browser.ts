import { createHash } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import { DeviceRuntimeSocket } from '../devices/local-runtime/socket'
import { tunnelBus } from '../devices/local-runtime/bus'
import { runtimePresenceStore } from '../devices/local-runtime/presence'
import { assertExpectedWorkspace, requireTaskCheckout } from './task-binding'
import { requireDeviceAccess } from '../devices/box-access'
import { resolveAvailableDeviceToolTargets } from '@/lib/claude-code-preview/preview-tools/local-exec'
import { requireProject } from './store'
import type { ExpectedWorkspace } from './contracts'
import type { ProjectScope } from './host'
import type { WSEvents } from 'hono/ws'

const coordinate = z.number().finite().min(0).max(2560)
const point = { x: coordinate, y: coordinate }
const scroll = z.number().finite().min(-8192).max(8192)
const flag = z.boolean()
const dimension = z.number().int().min(240).max(1920)
const address = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => {
    try {
      const url = new URL(value)

      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
    } catch {
      return false
    }
  })
// No page script, session, file path, device or native target is ever accepted from an input frame.
const input = z.union([
  z.object({ type: z.enum(['capture', 'back', 'forward', 'reload', 'end', 'detach']) }).strict(),
  z.object({ type: z.literal('navigate'), url: address }).strict(),
  z.object({ type: z.literal('handoff'), agent: flag }).strict(),
  z.object({ type: z.literal('history'), id: z.number().int().nonnegative() }).strict(),
  z.object({ type: z.literal('find'), query: z.string().min(1).max(240), previous: flag }).strict(),
  z
    .object({
      type: z.literal('resize'),
      width: dimension,
      height: dimension,
      mobile: flag,
      dark: flag,
    })
    .strict(),
  z.object({ type: z.enum(['click', 'pick', 'hover']), ...point }).strict(),
  z.object({ type: z.literal('scroll'), ...point, dx: scroll, dy: scroll }).strict(),
  z.object({ type: z.literal('text'), text: z.string().min(1).max(4096) }).strict(),
  z
    .object({
      type: z.literal('key'),
      key: z.string().min(1).max(24),
      control: flag,
      meta: flag,
      shift: flag,
      alt: flag,
    })
    .strict(),
])

export async function projectBrowserEvents(
  scope: ProjectScope,
  sessionId: string,
  expected: ExpectedWorkspace,
  tab: string,
  profile: 'task' | 'private',
): Promise<WSEvents> {
  const { teamId, ownerId } = scope
  const { checkout, task } = await requireTaskCheckout(scope, sessionId)
  const { projectId, workspaceId, computer, runtimeId, path } = checkout

  if (task.archivedAt || !projectId || !workspaceId)
    throw new AppError(404, 'project_missing', 'Open an active Project task.')
  assertExpectedWorkspace(checkout, expected)
  const { ownerId: userId, deviceId } = computer

  const authorize = async () => {
    const [current, project, device] = await Promise.all([
      agentConversations().findOne(
        {
          sessionId,
          userId: ownerId,
          teamId,
          runtimeId,
          archivedAt: { $exists: false },
          'workspace.projectId': projectId,
          'workspace.workspaceId': workspaceId,
          'workspace.path': path,
          'workspace.computer.ownerId': userId,
          'workspace.computer.deviceId': deviceId,
        },
        { projection: { _id: 1 } },
      ),
      requireProject(scope, projectId),
      requireDeviceAccess(ownerId, teamId, deviceId, 'manage'),
    ])

    if (
      !current ||
      !device.allowLocalExec ||
      device.userId !== userId ||
      project.archivedAt ||
      project.unregisteredAt ||
      project.computer.deviceId !== deviceId ||
      project.computer.ownerId !== userId
    )
      throw new AppError(403, 'browser_access_changed', 'The preview is no longer available.')
  }

  await authorize()
  const mayShare = async () => {
    const devices = await resolveAvailableDeviceToolTargets(
      { teamId, userId: ownerId, sessionId, locale: 'en' },
      'browser',
    )

    return devices.some((device) => device.deviceId === deviceId && device.ownerUserId === userId)
  }

  const key = createHash('sha256')
    .update(
      JSON.stringify([
        teamId,
        ownerId,
        userId,
        deviceId,
        projectId,
        sessionId,
        workspaceId,
        path,
        runtimeId,
      ]),
    )
    .digest('hex')

  return browserRelay({
    userId,
    ownerId,
    teamId,
    deviceId,
    key,
    sessionId,
    tab,
    profile,
    authorize,
    mayShare,
  })
}

export function browserRelay({
  userId,
  ownerId,
  teamId,
  deviceId,
  key,
  sessionId,
  tab,
  profile,
  authorize,
  mayShare,
}: {
  userId: string
  ownerId: string
  teamId: string
  deviceId: string
  key: string
  sessionId: string
  tab: string
  profile: 'task' | 'private'
  authorize: () => Promise<void>
  mayShare: () => Promise<boolean>
}): WSEvents {
  let shared = false
  const channel = new DeviceRuntimeSocket(
    { userId, actorId: ownerId, teamId, deviceId, purpose: 'projectBrowser' },
    { bus: tunnelBus(), presence: runtimePresenceStore() },
  )
  let stopped = false
  let opened = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let queue = Promise.resolve()
  let pending = 0
  const end = () => {
    if (stopped) return
    stopped = true
    clearTimeout(timer)
    channel.close()
  }

  return {
    onOpen(_event, ws) {
      const verify = async () => {
        if (stopped) return
        try {
          await authorize()
          if (shared && !(await mayShare())) {
            shared = false
            if (!stopped) channel.send(JSON.stringify({ type: 'handoff', agent: false }))
          }
          if (!stopped) timer = setTimeout(() => void verify(), 2000)
        } catch {
          end()
          ws.close(1008, 'Preview access changed')
        }
      }

      timer = setTimeout(() => void verify(), 2000)
      channel.addEventListener('open', () => {
        if (stopped) return
        opened = true
        channel.send(
          JSON.stringify({
            type: 'open',
            scope: key,
            session: sessionId,
            team: teamId,
            tab,
            profile,
          }),
        )
      })
      channel.addEventListener('message', ({ data }) => {
        if (stopped || typeof data !== 'string') return
        if (data.length > 5 * 1024 * 1024) {
          end()
          ws.close(1009, 'Preview too large')

          return
        }
        if (data.length < 256) {
          const event = JSON.parse(data) as { type?: string; agent?: boolean }

          if (event.type === 'control') shared = !!event.agent
        }
        ws.send(data)
      })
      channel.addEventListener('close', ({ code }) => {
        if (stopped) return
        end()
        if (code === 4400) ws.close(4400, 'This Computer does not support integrated preview')
        else ws.close(1011, 'Preview disconnected')
      })
      void channel.connect()
    },
    onMessage(event, ws) {
      if (stopped || !opened) return
      try {
        if (typeof event.data !== 'string' || event.data.length > 16384 || pending >= 64)
          throw new Error('Browser input is too large or too frequent.')
        const value = input.parse(JSON.parse(event.data))

        if (value.type === 'handoff' && value.agent && profile !== 'task')
          throw new Error('This browser profile cannot be handed to an agent.')
        if (value.type === 'end' || value.type === 'detach') {
          channel.send(JSON.stringify(value))
          end()
          ws.close(1000)

          return
        }
        pending++
        queue = queue
          .then(async () => {
            if (stopped) return
            if (value.type !== 'capture' && value.type !== 'hover') await authorize()
            if (value.type === 'handoff' && value.agent && !(await mayShare())) {
              if (!stopped)
                ws.send(
                  JSON.stringify({
                    type: 'error',
                    message:
                      'Select this Computer in the Task permissions before handing over control.',
                  }),
                )

              return
            }
            if (!stopped) channel.send(JSON.stringify(value))
          })
          .catch(() => {
            end()
            ws.close(1008, 'Preview access changed')
          })
          .finally(() => {
            pending--
          })
      } catch {
        end()
        ws.close(1008, 'Invalid preview input')
      }
    },
    onClose: end,
    onError: end,
  }
}
