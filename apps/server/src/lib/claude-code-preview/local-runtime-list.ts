import {
  isPendingRemoval,
  registryKey,
  reportedAgents,
  withReport,
} from '@/lib/agent/devices/agent-registry'
import {
  deviceOwner,
  isDeviceBridge,
  isPrivateComputer,
  listAccessibleDevices,
} from '@/lib/agent/devices/box-access'
import {
  localRuntimeId,
  opaqueComputerId,
  opaqueRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { tunnelModeOf } from '@/lib/agent/devices/local-runtime/protocol'

import { defaultDeps, reportedLocalAgent } from './local-agent-report'
import { runtimeLabel } from './runtime-provider'

import type { LocalRuntimeCatalogDeps, LocalRuntimeInstance } from './local-agent-report'
import type { RegisteredAgent } from '@/lib/agent/devices/agent-registry'

/**
 * The agents this person may place a conversation on, in a team they belong to:
 * their own computers, the Boxes shared with them, and teammates' computers shared with them.
 */
export async function listOwnLocalRuntimes(
  teamId: string,
  userId: string,
  deps: LocalRuntimeCatalogDeps = defaultDeps,
): Promise<LocalRuntimeInstance[]> {
  if (!(await deps.isMember(userId, teamId))) return []
  const devices = await listAccessibleDevices(userId, teamId, deps.access)
  const listed = await Promise.all(
    devices.map(async (device): Promise<LocalRuntimeInstance[]> => {
      // A Device Bridge exposes only local companion tools (cua/browser/files), never harnesses.
      if (isDeviceBridge(device)) return []
      // A teammate's computer: the desktop's approval wait still reads its level.
      const shared = !device.box && deviceOwner(device) !== userId
      const presence = await deps.getPresence(device.userId, device.deviceId)

      if (presence?.status && tunnelModeOf(presence.status) === 'bridge') return []
      // Every agent this computer ever had signed in, plus whatever it reports now (an
      // added agent appears once signed in; until then only its sign-in reaches it).
      const known = new Map<string, RegisteredAgent>()
      const registered = new Set((device.agents ?? []).map(registryKey))
      // One removed while the computer was offline stays gone until the computer deletes it.
      // A team key never signs into the local Pi home. Keep the default host
      // addressable while a previously connected private cloud computer sleeps.
      const sleeping: RegisteredAgent[] =
        !presence &&
        device.lastSeenAt &&
        device.box?.selfServe &&
        device.box.provider === 'docker' &&
        !registered.has('pi')
          ? [{ provider: 'pi', signedIn: false }]
          : []
      const seen = [
        ...sleeping,
        ...(device.agents ?? []),
        ...reportedAgents(presence?.status),
      ].filter((agent) => !isPendingRemoval(agent, device.removedAgents ?? []))

      for (const agent of seen)
        known.set(registryKey(agent), withReport(known.get(registryKey(agent)), agent))
      const running = [...known.values()].filter(
        (agent) => !device.box?.managed || (agent.provider === 'pi' && !agent.instanceId),
      )

      return Promise.all(
        running.map(async (agent): Promise<LocalRuntimeInstance> => {
          const { provider, instanceId, label } = agent
          const id = localRuntimeId({
            userId: device.userId,
            deviceId: device.deviceId,
            provider,
            instanceId,
          })
          const reported = presence ? reportedLocalAgent(presence.status, agent) : undefined
          const signedIn = reported ? reported.cli.loggedIn : agent.signedIn
          const customProvider = signedIn === true && reported?.cli.customProvider === true
          const apiKey = signedIn === true && !customProvider && reported?.cli.apiKey === true
          const expiresAt =
            signedIn === true && !apiKey && !customProvider
              ? reported?.cli.credentialExpiresAt
              : undefined
          const subscription =
            signedIn !== false &&
            !reported?.cli.apiKey &&
            !reported?.cli.customProvider &&
            !reported?.cli.credentialExpiresAt
              ? reported
              : undefined
          const added =
            instanceId && device.addedAgents?.find((entry) => entry.instanceId === instanceId)

          const ownerId = deviceOwner(device)
          const computerId =
            device.computerId ??
            opaqueComputerId({ userId: device.userId, deviceId: device.deviceId })
          const runtimeId = opaqueRuntimeId({
            kind: 'local',
            userId: device.userId,
            deviceId: device.deviceId,
            provider,
            instanceId,
          })

          return {
            id,
            runtimeId,
            computerId,
            ref: {
              kind: device.box ? 'vps_org' : 'local_device',
              ownerId: device.userId,
              teamId: device.box?.teamId ?? teamId,
              deviceId: device.deviceId,
              provider,
              ...(instanceId ? { instanceId } : {}),
            },
            provider,
            label: `${label ?? runtimeLabel(provider)} in ${device.label}`,
            status: 'active',
            kind: 'local',
            createdAt: device.createdAt.toISOString(),
            ...(provider === 'pi' && reported?.cli.proxyModels
              ? { proxyModels: reported.cli.proxyModels }
              : {}),
            local: {
              ownerUserId: ownerId,
              ...(device.box?.managed ? { managedComputer: true as const } : {}),
              privateComputer: isPrivateComputer(device, userId),
              deviceId: device.deviceId,
              deviceLabel: device.label,
              ...(label ? { agentLabel: label } : {}),
              ...(presence?.status?.desktopOpen === true ? { desktopOpen: true as const } : {}),
              ...(device.box ? { box: { provider: device.box.provider } } : {}),
              ...(shared ? { shared: { level: 'full' as const } } : {}),
              ...(instanceId ? { instanceId } : {}),
              ...(added ? { addedBy: { userId: added.userId, at: added.at.toISOString() } } : {}),
              // Reachable right now; offline, the last report still says who is signed in.
              online: reported !== undefined,
              signedIn,
              ...(customProvider ? { customProvider: true as const } : {}),
              ...(apiKey ? { apiKey: true as const } : {}),
              ...(expiresAt ? { credentialExpiresAt: expiresAt } : {}),
              ...(registered.has(registryKey(agent)) ? { everSignedIn: true as const } : {}),
              ...(subscription?.accountKey ? { accountKey: subscription.accountKey } : {}),
              ...(subscription?.usage !== undefined
                ? {
                    usage: subscription.usage,
                    ...(subscription.usageAt ? { usageAt: subscription.usageAt } : {}),
                  }
                : {}),
            },
          }
        }),
      )
    }),
  )

  return listed.flat()
}
