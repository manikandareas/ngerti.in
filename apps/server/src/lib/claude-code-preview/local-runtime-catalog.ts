import {
  isPendingRemoval,
  keepsAgent,
  registryKey,
  reportedAgents,
  withReport,
} from '@/lib/agent/devices/agent-registry'
import {
  deviceAccessDeps,
  deviceOwner,
  isDeviceBridge,
  listAccessibleDevices,
} from '@/lib/agent/devices/box-access'
import {
  localRuntimeId,
  localRuntimeUrl,
  opaqueComputerId,
  opaqueRuntimeId,
  parseLocalRuntimeId,
} from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { tunnelModeOf } from '@/lib/agent/devices/local-runtime/protocol'
import { requireAgentSignInAccess, requireDeviceUse } from '@/lib/agent/devices/manage-access'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { runtimeLabel } from './runtime-provider'
import { runtimeGone } from './runtime-refusal'

import type { RuntimeModelCatalog } from './runtime-models'
import type { PreviewRuntimeStatus } from './runtime-status'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'
import type { RegisteredAgent } from '@/lib/agent/devices/agent-registry'
import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { LocalAgentRef, RuntimeTargetRef } from '@/lib/agent/devices/local-runtime/address'
import type { LocalRuntimePresence } from '@/lib/agent/devices/local-runtime/presence'
import type {
  LocalAgentProvider,
  LocalAgentStatus,
  LocalRuntimeStatus,
} from '@/lib/agent/devices/local-runtime/protocol'
import type { LocalShareLevel } from '@/lib/agent/devices/local-share-types'
import type { AgentDeviceBox } from '@/lib/agent/devices/store'

export type LocalRuntimeSummary = {
  /** Who owns the computer; its address names the transport owner, which a handover keeps. */
  ownerUserId: string
  deviceId: string
  deviceLabel: string
  /** The agent's own name; absent while it has its provider's. */
  agentLabel?: string
  instanceId?: string
  /** The team member who added this agent through Ngertiin; absent for older and default agents. */
  addedBy?: { userId: string; at: string }
  /** Whether the computer reports this agent right now. */
  online: boolean
  /** Whether the owner's own CLI is signed in; null when the computer cannot tell. */
  signedIn: boolean | null
  apiKey?: true
  customProvider?: true
  credentialExpiresAt?: string
  /** Seen signed in at least once: the agent registry. A host's default agent no one used has none. */
  everSignedIn?: true
  /** Provider usage the computer reported, raw; normalized in runtime-quota. */
  usage?: unknown
  /** When that computer read the usage above. */
  usageAt?: string
  /** Which account's quota the agent spends, hashed by that computer; see runtime-quota-shape. */
  accountKey?: string
  /** Present when the computer is a Box Ngertiin made, rather than someone's own machine. */
  box?: Pick<AgentDeviceBox, 'provider'>
  /** Present when it is a teammate's own computer they share with the viewer; see local-share. */
  shared?: { level: Exclude<LocalShareLevel, 'off'> }
  /** The computer opens its desktop on request (runtime-desktop). */
  desktopOpen?: true
}

export type LocalRuntimeInstance = {
  id: string
  runtimeId: string
  computerId: string
  ref: RuntimeTargetRef
  provider: LocalAgentProvider
  label: string
  status: 'active'
  kind: 'local'
  createdAt: string
  local: LocalRuntimeSummary
}

export type LocalRuntimeCatalogDeps = {
  access: DeviceAccessDeps
  isMember: (userId: string, teamId: string) => Promise<boolean>
  getPresence: (userId: string, deviceId: string) => Promise<LocalRuntimePresence | null>
}

const defaultDeps: LocalRuntimeCatalogDeps = {
  access: deviceAccessDeps,
  isMember: (userId, teamId) => isActiveTeamMember(userId, teamId),
  getPresence: (userId, deviceId) => runtimePresenceStore().get(userId, deviceId),
}

/** Explicit instances never fall back to a provider's legacy default. */
export function reportedLocalAgent(
  status: LocalRuntimeStatus | undefined,
  ref: Pick<LocalAgentRef, 'provider' | 'instanceId'>,
): LocalAgentStatus | undefined {
  return ref.instanceId
    ? status?.instances?.find(
        (instance) => instance.instanceId === ref.instanceId && instance.provider === ref.provider,
      )
    : status?.agents[ref.provider]
}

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
      const seen = [...(device.agents ?? []), ...reportedAgents(presence?.status)].filter(
        (agent) => !isPendingRemoval(agent, device.removedAgents ?? []),
      )

      for (const agent of seen)
        known.set(registryKey(agent), withReport(known.get(registryKey(agent)), agent))
      const running = [...known.values()]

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
            local: {
              ownerUserId: ownerId,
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

/**
 * Checked on every turn and control call: someone who may use the computer, in a
 * team they still belong to.
 */
export async function resolveLocalRuntimeEndpoint(
  teamId: string,
  runtimeId: string,
  userId: string,
  /** `login` is the control channel for the agent's own sign-in, so signed out is fine. */
  purpose: 'transport' | 'control' | 'login',
  deps: LocalRuntimeCatalogDeps = defaultDeps,
  providerConnectionId?: string,
): Promise<TeamRuntimeEndpoint & { runtimeId: string }> {
  const ref = parseLocalRuntimeId(runtimeId)

  if (!ref || !(await deps.isMember(userId, teamId))) throw runtimeGone()
  let label: string
  let kept: boolean

  try {
    const access = purpose === 'login' ? requireAgentSignInAccess : requireDeviceUse
    const device = await access(userId, teamId, ref.deviceId, deps.access)

    // One removed while its computer was offline is gone, not waiting for the computer.
    if (
      device.userId !== ref.userId ||
      isDeviceBridge(device) ||
      isPendingRemoval(ref, device.removedAgents ?? [])
    )
      throw runtimeGone()
    label = `${runtimeLabel(ref.provider)} in ${device.label}`
    kept = keepsAgent(ref, device)
  } catch (error) {
    if (error instanceof AppError && error.status === 404) throw runtimeGone()
    throw error
  }
  // An offline Box is not woken here: the session queue waits for it (queued-turn.ts).
  const presence = await deps.getPresence(ref.userId, ref.deviceId)
  const agent = reportedLocalAgent(presence?.status, ref)

  // Removed from its computer: no report will bring it back, so it is gone, not offline.
  if (!agent && !kept && purpose !== 'login') throw runtimeGone()
  // Signing in needs only the computer: an agent added a moment ago may not be in its last
  // report yet, and the host's own sign-in answers for it (the login retries while it starts).
  if (!presence || (!agent && purpose !== 'login'))
    throw new AppError(
      409,
      'runtime_offline',
      'The computer running this agent is offline. Open Ngertiin on it with the local agent turned on.',
      // The placement just authorized: a send to an offline computer queues for it (queueForOfflineComputer).
      { runtimeId, deviceId: ref.deviceId, runtimeLabel: label },
    )
  // A key-bound session has its own credentials. Dispatch still rechecks the
  // connection grant and the adapter receives only a per-turn proxy token.
  // Pi's status and cancellation channel must still work after the key is revoked.
  const needsLogin =
    purpose !== 'login' &&
    ref.provider !== 'muse-code' &&
    !(ref.provider === 'pi' && (purpose === 'control' || providerConnectionId?.trim()))

  if (agent?.cli.loggedIn === false && needsLogin)
    throw new AppError(
      409,
      'runtime_login_required',
      `Sign in to ${runtimeLabel(ref.provider)} on the computer running this agent before it can run conversations.`,
    )

  return {
    url: localRuntimeUrl(ref, teamId, userId),
    authKey: purpose === 'login' ? 'control' : purpose,
    runtimeId,
    external: true,
    local: { userId: ref.userId, deviceId: ref.deviceId },
    ...(ref.provider === 'claude-code' ? {} : { provider: ref.provider }),
    ...(presence.status?.backendUrl ? { backendUrl: presence.status.backendUrl } : {}),
  }
}

/** The computer reports its agent's models when it connects, so none need a conversation first. */
export async function localRuntimeModels(
  runtimeId: string,
  model: string | undefined,
  deps: Pick<LocalRuntimeCatalogDeps, 'getPresence'> = defaultDeps,
): Promise<RuntimeModelCatalog> {
  const ref = parseLocalRuntimeId(runtimeId)
  const agent = ref
    ? reportedLocalAgent((await deps.getPresence(ref.userId, ref.deviceId))?.status, ref)
    : undefined
  const catalog = agent?.models

  // A signed-out agent lists nothing until someone signs it in on that computer.
  if (!catalog)
    return { models: [], reason: agent?.cli.loggedIn === false ? 'signed-out' : 'unreported' }
  const modelId = model && model !== 'default' ? model : catalog.defaultModel
  // A controls-only report names no model: its entry answers a caller asking for none.
  const split = catalog.controlsOnly && (!model || model === 'default')
  const controls = catalog.controls[modelId] ?? (split ? catalog.controls.default : undefined)

  if (!controls) return { models: catalog.models }

  return { models: catalog.models, controls: { ...(modelId ? { modelId } : {}), ...controls } }
}

/** A local runtime's status comes from its computer's tunnel, not a probe. */
export async function localRuntimeStatus(
  runtimeId: string,
  deps: Pick<LocalRuntimeCatalogDeps, 'getPresence'> = defaultDeps,
): Promise<PreviewRuntimeStatus> {
  const ref = parseLocalRuntimeId(runtimeId)
  const presence = ref ? await deps.getPresence(ref.userId, ref.deviceId) : null
  const agent = ref ? reportedLocalAgent(presence?.status, ref) : undefined
  const online = agent !== undefined
  const signedIn = agent?.cli.loggedIn

  return {
    configured: true,
    selected: true,
    connected: online,
    online,
    attachedConversations: null,
    busyConversations: null,
    ...(agent?.version ? { runtimeAdapterVersion: agent.version } : {}),
    ...(typeof signedIn === 'boolean' ? { authenticated: signedIn } : {}),
    ...(signedIn && agent?.cli.customProvider
      ? { customProvider: true as const }
      : signedIn && agent?.cli.apiKey
        ? { apiKey: true as const }
        : signedIn && agent?.cli.credentialExpiresAt
          ? { credentialExpiresAt: agent.cli.credentialExpiresAt }
          : {}),
  }
}
