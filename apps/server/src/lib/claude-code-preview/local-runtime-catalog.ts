import { isPendingRemoval, keepsAgent } from '@/lib/agent/devices/agent-registry'
import { isDeviceBridge } from '@/lib/agent/devices/box-access'
import { localRuntimeUrl, parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { requireAgentSignInAccess, requireDeviceUse } from '@/lib/agent/devices/manage-access'
import { AppError } from '@/lib/errors'
import { runtimeLabel } from './runtime-provider'
import { runtimeGone } from './runtime-refusal'
import type { RuntimeModelCatalog } from './runtime-models'
import type { PreviewRuntimeStatus } from './runtime-status'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'

import { defaultDeps, reportedLocalAgent } from './local-agent-report'
import type { LocalRuntimeCatalogDeps } from './local-agent-report'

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

export { reportedLocalAgent } from './local-agent-report'
export type {
  LocalRuntimeSummary,
  LocalRuntimeInstance,
  LocalRuntimeCatalogDeps,
} from './local-agent-report'
export { listOwnLocalRuntimes } from './local-runtime-list'
