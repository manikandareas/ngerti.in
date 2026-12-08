import { createHash } from 'node:crypto'

import { LOCAL_AGENT_PROVIDERS } from './protocol'

import type { LocalAgentProvider, TunnelPurpose } from './protocol'

export type LocalRuntimeRef = { userId: string; deviceId: string }

/** One agent on one computer: each provider the computer runs is its own agent. */
export type LocalAgentRef = LocalRuntimeRef & { provider: LocalAgentProvider; instanceId?: string }

export type ExecutionTargetKind =
  | 'vps_org'
  | 'vps_user_sandbox'
  | 'local_device'
  | 'external'
  | 'development'
  | 'managed'

/** Structured reference carried alongside opaque runtime/computer/provider UUIDs. */
export type RuntimeTargetRef = {
  kind: ExecutionTargetKind
  ownerId?: string
  teamId?: string
  deviceId?: string
  provider: string
  providerConnectionId?: string
  instanceId?: string
}

const RUNTIME_ID_PREFIX = 'local_'
// Claude Code's ids predate the others and carry no provider.
const DEFAULT_PROVIDER = 'claude-code'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu
const INSTANCE_ID = UUID_PATTERN
const URL_SCHEME = 'ngertiin-device:'
const SEGMENT = /^[A-Za-z0-9-]{1,128}$/u

/** Deterministic RFC 4122-shaped opaque UUID from a canonical key (used for legacy rows without a persisted UUID). */
function deterministicOpaqueUuid(namespace: string, key: string): string {
  const bytes = createHash('sha256').update(`${namespace}:${key}`).digest().subarray(0, 16)

  // Version 5 (SHA-derived) and RFC 4122 variant bits.
  const b6 = bytes[6] ?? 0
  const b8 = bytes[8] ?? 0

  bytes[6] = (b6 & 0x0f) | 0x50
  bytes[8] = (b8 & 0x3f) | 0x80
  const hex = bytes.toString('hex')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export function isOpaqueUuid(value: string | undefined): boolean {
  return value !== undefined && UUID_PATTERN.test(value)
}

/** Stable opaque UUID for a computer record `(userId, deviceId)`. */
export function opaqueComputerId(ref: LocalRuntimeRef): string {
  return deterministicOpaqueUuid('ngertiin.computer', `${ref.userId}:${ref.deviceId}`)
}

/** Stable opaque UUID for a runtime target (local agent, user sandbox, external, or development runtime). */
export function opaqueRuntimeId(
  ref:
    | { kind: 'local'; userId: string; deviceId: string; provider: string; instanceId?: string }
    | { kind: 'vps_user_sandbox'; teamId: string; ownerId: string; provider: string }
    | { kind: 'external' | 'development' | 'managed'; teamId?: string; id: string; provider: string },
): string {
  if (ref.kind === 'local') {
    const key = [ref.userId, ref.deviceId, ref.provider, ref.instanceId ?? 'default'].join(':')

    return deterministicOpaqueUuid('ngertiin.runtime.local', key)
  }
  if (ref.kind === 'vps_user_sandbox') {
    return deterministicOpaqueUuid(
      'ngertiin.runtime.vps_user_sandbox',
      `${ref.teamId}:${ref.ownerId}:${ref.provider}`,
    )
  }

  return isOpaqueUuid(ref.id)
    ? ref.id.toLowerCase()
    : deterministicOpaqueUuid(
        `ngertiin.runtime.${ref.kind}`,
        `${ref.teamId ?? ''}:${ref.provider}:${ref.id}`,
      )
}

const USER_SANDBOX_RUNTIME_PREFIX = 'sandbox_'

export type UserSandboxRuntimeRef = {
  teamId: string
  userId: string
  provider: LocalAgentProvider
}

/** Canonical runtime catalog ID for a user's isolated VPS sandbox + provider. */
export function userSandboxRuntimeId(
  teamId: string,
  userId: string,
  provider: string,
): string {
  return `${USER_SANDBOX_RUNTIME_PREFIX}${teamId}_${userId}_${provider}`
}

export function parseUserSandboxRuntimeId(runtimeId: string): UserSandboxRuntimeRef | undefined {
  if (!runtimeId.startsWith(USER_SANDBOX_RUNTIME_PREFIX)) return undefined
  const [teamId, userId, rawProvider, ...rest] = runtimeId
    .slice(USER_SANDBOX_RUNTIME_PREFIX.length)
    .split('_')

  if (rest.length || !teamId || !userId || !SEGMENT.test(teamId) || !SEGMENT.test(userId)) {
    return undefined
  }
  const provider = localProvider(rawProvider)

  if (!provider) return undefined

  return { teamId, userId, provider }
}

const ORG_SLOT_SANDBOX_PREFIX = 'slot-'

/**
 * Sandbox owner key for an org-shared subscription: each slot gets its own container,
 * so slots never share a uid with another slot's credentials.
 */
export function orgSlotSandboxKey(connectionId: string): string {
  return `${ORG_SLOT_SANDBOX_PREFIX}${connectionId}`
}

/** The connectionId an org-slot sandbox key belongs to, or undefined for a member's own sandbox. */
export function orgSlotConnectionIdOf(sandboxKey: string): string | undefined {
  return sandboxKey.startsWith(ORG_SLOT_SANDBOX_PREFIX)
    ? sandboxKey.slice(ORG_SLOT_SANDBOX_PREFIX.length)
    : undefined
}

export function isUserSandboxRuntimeId(runtimeId: string | undefined): boolean {
  return runtimeId !== undefined && parseUserSandboxRuntimeId(runtimeId) !== undefined
}

/**
 * Backward-compatible resolver for runtime identifiers:
 * - Legacy composite `local_<userId>_<deviceId>[_<provider>][_<instanceId>]` strings resolve directly.
 * - Structured references resolve without parsing string IDs.
 * - Opaque UUIDs resolve through an optional lookup callback against persisted/active runtime catalogs.
 */
export async function resolveLocalRuntimeRef(
  target: string | Partial<RuntimeTargetRef> | undefined,
  lookupByOpaqueId?: (opaqueId: string) => Promise<LocalAgentRef | undefined> | LocalAgentRef | undefined,
): Promise<LocalAgentRef | undefined> {
  if (!target) return undefined
  if (typeof target !== 'string') {
    const provider = localProvider(target.provider)

    if (target.ownerId && target.deviceId && provider) {
      return {
        userId: target.ownerId,
        deviceId: target.deviceId,
        provider,
        ...(target.instanceId ? { instanceId: target.instanceId } : {}),
      }
    }

    return undefined
  }
  const legacy = parseLocalRuntimeId(target)

  if (legacy) return legacy
  if (isOpaqueUuid(target) && lookupByOpaqueId) return await lookupByOpaqueId(target)

  return undefined
}

/** A local agent's id in a team's runtime list: owner, device and provider, never a team. */
export function localRuntimeId({ userId, deviceId, provider, instanceId }: LocalAgentRef): string {
  const id = `${RUNTIME_ID_PREFIX}${userId}_${deviceId}`

  if (instanceId) {
    if (!INSTANCE_ID.test(instanceId)) throw new Error('Invalid agent instance id')

    return `${id}_${provider}_${instanceId}`
  }

  return provider === DEFAULT_PROVIDER ? id : `${id}_${provider}`
}

function localProvider(value: string | undefined): LocalAgentProvider | undefined {
  return LOCAL_AGENT_PROVIDERS.find((provider) => provider === value)
}

export function parseLocalRuntimeId(runtimeId: string): LocalAgentRef | undefined {
  if (!runtimeId.startsWith(RUNTIME_ID_PREFIX)) return undefined
  const [userId, deviceId, suffix, instanceId, ...rest] = runtimeId
    .slice(RUNTIME_ID_PREFIX.length)
    .split('_')

  if (rest.length || !userId || !deviceId || !SEGMENT.test(userId) || !SEGMENT.test(deviceId))
    return undefined
  if (instanceId !== undefined) {
    const provider = localProvider(suffix)

    if (!INSTANCE_ID.test(instanceId) || !provider) return undefined

    return { userId, deviceId, provider, instanceId }
  }
  if (suffix === undefined) return { userId, deviceId, provider: DEFAULT_PROVIDER }
  const provider = localProvider(suffix)

  return provider && provider !== DEFAULT_PROVIDER ? { userId, deviceId, provider } : undefined
}

export function isLocalRuntimeId(runtimeId: string | undefined): boolean {
  return runtimeId !== undefined && parseLocalRuntimeId(runtimeId) !== undefined
}

/**
 * The address a conversation is pinned to. It names no host: the backend reaches
 * the runtime only through the tunnel its computer holds open.
 */
export function localRuntimeUrl(ref: LocalAgentRef, teamId: string, actorId = ref.userId): string {
  const query = new URLSearchParams({ team: teamId })

  // Only someone other than the owner (a Box's member) adds an actor; owners' URLs stay as they were.
  if (actorId !== ref.userId) query.set('actor', actorId)

  if (ref.provider !== DEFAULT_PROVIDER) query.set('provider', ref.provider)
  if (ref.instanceId) query.set('instance', ref.instanceId)

  return `${URL_SCHEME}//runtime/${encodeURIComponent(ref.userId)}/${encodeURIComponent(ref.deviceId)}?${query.toString()}`
}

export function isLocalRuntimeUrl(url: string): boolean {
  return url.startsWith(`${URL_SCHEME}//`)
}

/** A computer's address without who is acting on it: the same agent whoever sends. */
export function runtimeAddress(url: string): string {
  if (!isLocalRuntimeUrl(url)) return url
  const parsed = new URL(url)

  parsed.searchParams.delete('actor')

  return parsed.toString()
}

/**
 * Whether two addresses reach the same runtime. A teammate's turn on someone's
 * computer carries `actor`, but runs on the same agent as the owner's (#1488).
 */
export function sameRuntimeUrl(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && runtimeAddress(a) === runtimeAddress(b)
}

export function parseLocalRuntimeUrl(
  url: string,
): (LocalAgentRef & { teamId: string; actorId: string }) | undefined {
  if (!isLocalRuntimeUrl(url)) return undefined
  try {
    const parsed = new URL(url)
    const [userId, deviceId, ...rest] = parsed.pathname
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part))
    const teamId = parsed.searchParams.get('team')
    const actorId = parsed.searchParams.get('actor') ?? userId
    const rawProvider = parsed.searchParams.get('provider')

    const provider = rawProvider === null ? DEFAULT_PROVIDER : localProvider(rawProvider)

    if (!provider) return undefined
    const instanceId = parsed.searchParams.get('instance')

    if (instanceId !== null && !INSTANCE_ID.test(instanceId)) return undefined

    if (rest.length || !userId || !deviceId || !teamId || !actorId) return undefined
    if (![userId, deviceId, teamId, actorId].every((part) => SEGMENT.test(part))) return undefined

    return { userId, deviceId, teamId, actorId, provider, ...(instanceId ? { instanceId } : {}) }
  } catch {
    return undefined
  }
}

const BEARER_PREFIX = 'openab.bearer.'

/**
 * A local endpoint carries its purpose where a remote one carries its key: the
 * computer holds the runtime's real keys and picks one per stream.
 */
export function purposeFromProtocols(protocols: string[]): TunnelPurpose {
  const bearer = protocols.find((protocol) => protocol.startsWith(BEARER_PREFIX))

  return bearer?.slice(BEARER_PREFIX.length) === 'control' ? 'control' : 'transport'
}
