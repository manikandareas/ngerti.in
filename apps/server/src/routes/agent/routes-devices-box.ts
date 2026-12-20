import { Hono } from 'hono'
import { z } from 'zod'
import {
  deviceAccess,
  isPrivateComputer,
  listAccessibleDevices,
  losingUse,
  memberAccess,
  requireDeviceAccess,
} from '@/lib/agent/devices/box-access'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { deviceView } from './device-view'
import { readTeamIdCandidate } from './team-scope'
import type { AgentDeviceRouteDependencies } from './routes-devices'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { AuthVariables } from '@/middleware/auth'

import { boxCreateSchema, nextBoxLabel, deviceParam, boxAccessSchema } from './device-box-input'

// Fast double-click guard. The database slot also serializes requests across replicas.
const cloudComputersBeingCreated = new Map<string, Promise<AgentDevice>>()

const ownCloudComputer = (device: AgentDevice, userId: string, teamId: string | undefined) =>
  device.box?.provider === 'docker' &&
  device.box.teamId === teamId &&
  device.box.createdBy === userId

export function createAgentDeviceBoxRoutes(deps: AgentDeviceRouteDependencies) {
  const routes = new Hono<{ Variables: AuthVariables }>()
  const viewOrGone = async (device: AgentDevice, online?: boolean) => {
    const view = await deviceView(deps, device, 'manage', online)

    if (!view) throw new AppError(404, 'not_found', 'This computer no longer exists')

    return view
  }
  const requireBoxes = () => {
    if (!deps.box)
      throw new AppError(
        503,
        'box_unavailable',
        'Computers from Ngertiin are off on this deployment',
      )

    return deps.box
  }

  // The caller's own devices, online or not; a Box carries its machine's state.
  routes.get('/devices', async (c) => {
    const userId = c.get('userId')
    const teamId = readTeamIdCandidate(c)
    // Only devices the viewer may use are listed, so only they get metrics read or demanded.
    const devices = await listAccessibleDevices(userId, teamId, deps.access)
    const role = teamId ? await deps.access.role(userId, teamId) : null
    const demand = c.req.query('metrics') === 'true'

    const selfServe = deps.box?.selfServe?.() ?? false

    return c.json({
      boxAvailable: deps.box?.available() ?? false,
      /** New ones are cloud computers on this host rather than instabox machines. */
      cloudComputers: selfServe,
      // With cloud computers on this host every member, administrators too, makes their own, once per team.
      canCreateBox: selfServe
        ? role !== null && !devices.some((d) => ownCloudComputer(d, userId, teamId))
        : role === 'ADMINISTRATOR',
      devices: (
        await Promise.all(
          devices.map(async (device) => {
            const level = deviceAccess(device, userId, teamId) ?? 'use'
            const view = await deviceView(deps, device, level)

            return view
              ? {
                  ...view,
                  privateComputer: isPrivateComputer(device, userId),
                  // The host reports under its transport owner, never the viewer.
                  ...(view.online
                    ? await deps.readMetrics(device.userId, device.deviceId, demand)
                    : { metrics: null, metricsStatus: 'offline', metricsReceivedAt: null }),
                  ...(await deps.ownComputer(
                    { ...device, managesBox: Boolean(device.box) && level !== 'use' },
                    userId,
                  )),
                  // A Box's displays besides its own, for the desktop's screen switcher.
                  ...(view.box && view.online
                    ? {
                        desktops: await deps.boxDesktops(
                          device.userId,
                          device.deviceId,
                          userId,
                          teamId,
                        ),
                      }
                    : {}),
                }
              : null
          }),
        )
      ).filter((view) => view !== null),
    })
  })

  // A Box: a cloud machine made for this user, joined with its own one-time token. With
  // `instaboxAccountId` it is on that team account, which instabox bills, not the deployment's.
  routes.post('/devices/boxes', zv('json', boxCreateSchema), async (c) => {
    const box = requireBoxes()
    const { label, teamId: requestedTeamId, vcpus, access: requested } = c.req.valid('json')
    const teamId = readTeamIdCandidate(c, requestedTeamId)

    if (!teamId)
      throw new AppError(400, 'team_required', 'A computer from Ngertiin is made in a team')
    const role = await deps.access.role(c.get('userId'), teamId)
    // A member's own cloud computer on this host; an instabox account stays the admins'.
    const selfServe = (box.selfServe?.() ?? false) && !c.req.valid('json').instaboxAccountId

    if (role !== 'ADMINISTRATOR' && !(selfServe && role !== null))
      throw new AppError(
        403,
        'forbidden',
        'Only team administrators can create a computer from Ngertiin',
      )
    const exists = () =>
      new AppError(409, 'cloud_computer_exists', 'You already have a cloud computer in this team')
    // A second request while the first still creates (double click, retry) would pass the check.
    const creating = `${teamId}:${c.get('userId')}`

    const existing = async () =>
      (await deps.listDevices(c.get('userId'))).find((device) =>
        ownCloudComputer(device, c.get('userId'), teamId),
      )
    const reusable = (device: AgentDevice) => {
      if (
        !ownCloudComputer(device, c.get('userId'), teamId) ||
        !isPrivateComputer(device, c.get('userId')) ||
        device.box?.cleanupAt ||
        requested?.everyone ||
        requested?.userIds.length
      )
        throw exists()
      return device
    }
    if (selfServe) {
      const previous = await existing()
      if (previous) return c.json(await viewOrGone(reusable(previous)), 200)
      const pending = cloudComputersBeingCreated.get(creating)
      if (pending) return c.json(await viewOrGone(reusable(await pending)), 200)
    }
    const create = async () => {
      // Stored with the Box itself, so a Box is never made without the access asked for.
      const shared = requested && memberAccess(await deps.teamMembers(teamId), requested)
      return box.create(
        c.get('userId'),
        teamId,
        // One per member, named as the web names it.
        label ??
          (selfServe
            ? 'Cloud computer'
            : nextBoxLabel((await deps.listDevices(c.get('userId'))).map((d) => d.label))),
        { vcpus, shared, accountId: c.req.valid('json').instaboxAccountId },
      )
    }
    let reused = false
    const pending = create().catch(async (error: unknown) => {
      if (selfServe && error instanceof Error && 'code' in error && error.code === 11000) {
        const previous = await existing()
        if (!previous) throw exists()
        reused = true
        return reusable(previous)
      }
      throw error
    })
    if (selfServe) cloudComputersBeingCreated.set(creating, pending)
    try {
      const device = await pending
      return c.json(await viewOrGone(device), reused ? 200 : 201)
    } finally {
      if (selfServe) cloudComputersBeingCreated.delete(creating)
    }
  })

  // Desktop 0.130 and older ask here for an instabox link to a Box's desktop, which instabox
  // no longer gives a workspace key (#4100). Whoever manages it now opens it through its host,
  // as the owner's computers open; these releases do that too once the device list offers it, and
  // come here only while the host is not connected, when there is nothing to show yet.
  routes.post('/devices/:deviceId/box/desktop', zv('param', deviceParam), async (c) => {
    await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      c.req.valid('param').deviceId,
      'manage',
      deps.access,
    )
    throw new AppError(409, 'box_state', 'The computer is not connected yet')
  })

  // Rename any of the caller's own devices, a Box or a computer.
  routes.patch(
    '/devices/:deviceId',
    zv('param', deviceParam),
    zv('json', z.object({ label: z.string().trim().min(1).max(200) })),
    async (c) => {
      const { deviceId } = c.req.valid('param')
      const { label } = c.req.valid('json')

      const device = await requireDeviceAccess(
        c.get('userId'),
        readTeamIdCandidate(c),
        deviceId,
        'manage',
        deps.access,
      )

      if (!(await deps.renameDevice(device.userId, deviceId, label)))
        throw new AppError(404, 'not_found', `No device ${deviceId}`)

      return c.json({ ok: true })
    },
  )

  routes.post('/devices/:deviceId/box/pause', zv('param', deviceParam), async (c) => {
    const target = await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      c.req.valid('param').deviceId,
      'manage',
      deps.access,
    )
    const device = await requireBoxes().pause(target.userId, target.deviceId)

    return c.json(await viewOrGone(device, false))
  })

  routes.post('/devices/:deviceId/box/resume', zv('param', deviceParam), async (c) => {
    const target = await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      c.req.valid('param').deviceId,
      'manage',
      deps.access,
    )
    const device = await requireBoxes().resume(target.userId, target.deviceId)

    return c.json(await viewOrGone(device))
  })

  // Who may use a Box: its owner and managers decide. Whoever loses access has their open
  // terminal, CUA and chat streams on it closed; a one-shot exec already sent finishes.
  routes.put(
    '/devices/:deviceId/box/access',
    zv('param', deviceParam),
    zv('json', boxAccessSchema),
    async (c) => {
      const teamId = readTeamIdCandidate(c)
      const device = await requireDeviceAccess(
        c.get('userId'),
        teamId,
        c.req.valid('param').deviceId,
        'manage',
        deps.access,
      )
      const boxTeam = device.box?.teamId ?? ''
      const members = await deps.teamMembers(boxTeam)
      const access = memberAccess(members, c.req.valid('json'))
      const by = { actorUserId: c.get('userId'), via: 'box_access' as const }

      if (!(await deps.setTeamUse(device.userId, device.deviceId, boxTeam, access, by)))
        throw new AppError(404, 'device_not_found', 'Device is not available')
      const memberIds = members.map((member) => member.id)

      await deps.revokeStreams([device], losingUse(memberIds, device, boxTeam, access))

      return c.json({ access })
    },
  )

  routes.delete('/devices/:deviceId/box', zv('param', deviceParam), async (c) => {
    const { deviceId } = c.req.valid('param')
    const { userId } = await requireDeviceAccess(
      c.get('userId'),
      readTeamIdCandidate(c),
      deviceId,
      'owner',
      deps.access,
    )

    // Close the Box's tunnel cleanly before its machine goes, not by a dropped socket.
    if (await deps.revokeCredential(userId, deviceId)) await deps.disconnect(userId, deviceId)
    const killed = await requireBoxes().destroy(userId, deviceId)

    await deps.deleteDevice(userId, deviceId)

    // Deleted either way; the owner hears when its machine may still run at the provider.
    return c.json({ ok: true, ...(killed ? {} : { machineLeft: true }) })
  })

  return routes
}

export { nextBoxLabel } from './device-box-input'
