import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { isActiveTeamMember } from '@/lib/agent/devices/store'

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
  privateComputer?: boolean
  managedComputer?: true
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
  proxyModels?: string[]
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

export const defaultDeps: LocalRuntimeCatalogDeps = {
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
