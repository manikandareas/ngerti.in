import { z } from 'zod'
import { boxMetricsSchema } from '../metrics-schema'
import type { TunnelPurpose } from './tunnel-purpose'

import { localAgentInstanceStatusSchema, localAgentStatusSchema } from './agent-status'
import type { LocalAgentProvider } from './agent-status'

export type { TunnelPurpose }

/** Execution mode advertised by a device tunnel during status handshake. */
export const TUNNEL_MODES = ['bridge', 'full_runtime'] as const
export type TunnelMode = (typeof TUNNEL_MODES)[number]

/** Explicit capability set advertised by a device tunnel. */
export const TUNNEL_CAPABILITIES = ['cua', 'browser', 'files', 'exec', 'harness'] as const
export type TunnelCapability = (typeof TUNNEL_CAPABILITIES)[number]

/** Close code emitted when the user triggers local Panic / Emergency Stop on their device. */
export const TUNNEL_STREAM_USER_LOCAL_STOP = 4499

export const localRuntimeStatusSchema = z.object({
  /** Execution mode: `bridge` exposes only local companion tools (strictly owner-private, no harnesses). */
  mode: z.enum(TUNNEL_MODES).optional(),
  /** Explicit capabilities advertised by the device tunnel. */
  capabilities: z.array(z.enum(TUNNEL_CAPABILITIES)).max(16).optional(),
  /** Explicitly false for Device Bridge tunnels that host no local AI harness daemons. */
  harnessHost: z.boolean().optional(),
  agentInstances: z.boolean().optional(),
  instances: z
    .array(localAgentInstanceStatusSchema)
    .max(100)
    .refine(
      (instances) =>
        new Set(instances.map((instance) => instance.instanceId)).size === instances.length,
      'Duplicate agent instance id',
    )
    .optional(),
  localAttachments: z.boolean().optional(),
  fileImport: z.boolean().optional(),
  localExec: z.boolean().optional(),
  projectProtocol: z.literal('windows-v1').optional(),
  localUpload: z.boolean().optional(),
  localDownload: z.boolean().optional(),
  localMetrics: z.boolean().optional(),
  localTerminal: z.boolean().optional(),
  localCua: z.boolean().optional(),
  // Absent on older Codex hosts. Never infer a JavaScript host from native input.
  cuaProtocol: z.literal('native-v1').optional(),
  /** This computer's Desktop drives its workspace browser tabs for `local_browser`. */
  localBrowser: z.boolean().optional(),
  browserDownload: z.boolean().optional(),
  /** This computer's Desktop streams a dock browser tab to its owner's phone. */
  localBrowserView: z.boolean().optional(),
  localProjectBrowser: z.boolean().optional(),
  /** This computer opens a conversation's desktop on request (`method: 'desktop'`). */
  desktopOpen: z.boolean().optional(),
  desktopInputLease: z.boolean().optional(),
  /** The `ngertiin` CLI running this host; a Box updates by installing a newer one. */
  cliVersion: z.string().max(50).optional(),
  /** The Ngertiin Desktop running this host, and an update it found: downloading, or staged for
   *  the restart its owner may ask for from another computer (`method: 'update'`). Never fatal. */
  app: z
    .object({
      version: z.string().max(50),
      update: z.object({ version: z.string().max(50), ready: z.boolean() }).optional(),
    })
    .optional()
    .catch(undefined),
  /** Whether this computer installs updates by itself when idle; `method: 'autoInstall'` sets it. */
  autoInstall: z.boolean().optional().catch(undefined),
  /** Desktops this computer runs for conversations (a Box: one X display per session; a Mac: its screen, :0). */
  desktops: z
    .array(
      z.object({
        display: z.number().int().min(0).max(255),
        sessionId: z.string().min(1).max(128),
      }),
    )
    .max(64)
    .optional(),
  agents: z.object({
    'claude-code': localAgentStatusSchema.optional(),
    codex: localAgentStatusSchema.optional(),
    grok: localAgentStatusSchema.optional(),
    antigravity: localAgentStatusSchema.optional(),
    opencode: localAgentStatusSchema.optional(),
    dsh: localAgentStatusSchema.optional(),
    hermes: localAgentStatusSchema.optional(),
    pi: localAgentStatusSchema.optional(),
    'muse-code': localAgentStatusSchema.optional(),
  }),
  backendUrl: z.string().url().max(500).optional(),
})

export type LocalRuntimeStatus = z.infer<typeof localRuntimeStatusSchema>

const streamIdSchema = z.string().min(1).max(64)
// One ACP frame; openab caps a session/update well below this.
const payload = z.string().max(8 * 1024 * 1024)

/** Desktop → backend over the tunnel WebSocket. */
export const desktopFrameSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('status'), status: localRuntimeStatusSchema }),
  z.object({ t: z.literal('metrics'), metrics: boxMetricsSchema }),
  z.object({ t: z.literal('opened'), s: streamIdSchema }),
  z.object({ t: z.literal('data'), s: streamIdSchema, d: payload }),
  z.object({
    t: z.literal('close'),
    s: streamIdSchema,
    code: z.number().int().optional(),
    reason: z.string().max(500).optional(),
  }),
  z.object({ t: z.literal('pong') }),
  // Why the computer gave up its previous tunnel, sent once the new one is open.
  z.object({
    t: z.literal('dropped'),
    reason: z.enum(['idle', 'error', 'closed', 'reconnect']),
    code: z.number().int().optional(),
    silentMs: z.number().int().nonnegative(),
  }),
  // User pressed the local Panic / Emergency Stop hotkey on the Desktop App to halt remote CUA.
  z.object({
    t: z.literal('user_local_stop'),
    s: streamIdSchema.optional(),
    reason: z.string().max(500).optional(),
  }),
])

export type DesktopFrame = z.infer<typeof desktopFrameSchema>

/** Backend → desktop over the tunnel WebSocket. */
export type BackendFrame =
  | {
      t: 'open'
      s: string
      purpose: TunnelPurpose
      provider?: LocalAgentProvider
      instanceId?: string
    }
  | { t: 'data'; s: string; d: string }
  | { t: 'close'; s: string; reason?: string }
  | { t: 'ping' }
  | { t: 'metrics'; leaseMs: number }

/** Any replica → the replica holding the device's tunnel. */
export type HolderMessage =
  | {
      t: 'open'
      s: string
      conn: string
      teamId: string
      /** Who opened the stream; the tunnel's owner only routes it. */
      actorId: string
      projectProtocol?: 'windows-v1'
      browserDownload?: true
      cuaProtocol?: 'native-v1'
      purpose: TunnelPurpose
      provider?: LocalAgentProvider
      instanceId?: string
    }
  /** `conn` names the tunnel the stream opened on; a replica from before it was added sends none. */
  | { t: 'data'; s: string; d: string; conn?: string }
  | { t: 'close'; s: string }
  | { t: 'supersede'; conn: string; previous?: string }
  | { t: 'revoke' }
  /** Close what one person opened; the tunnel and everyone else's streams stay. */
  /** Without a team, every team's streams of that person close; with one, only that team's. */
  | { t: 'revoke-actor'; actorId: string; teamId?: string }
  /** The holder's own echo, proving its subscription still delivers. */
  | { t: 'ping'; conn: string }
  | { t: 'metrics'; conn: string; leaseMs: number }

/** The holder → the replica that opened one stream. */
export type StreamMessage =
  { t: 'opened' } | { t: 'data'; d: string } | { t: 'close'; code?: number; reason?: string }

export function holderChannel(userId: string, deviceId: string): string {
  return `agent:device:runtime:holder:${userId}:${deviceId}`
}

export function streamChannel(streamId: string): string {
  return `agent:device:runtime:stream:${streamId}`
}

export function parseJson<T>(raw: string): T | undefined {
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

/** An added agent by its instance id, or a Box's default agent by its provider. */
export type RemovableAgent = { instanceId: string } | { provider: LocalAgentProvider }

/** Effective tunnel mode; legacy hosts omitting `mode` are treated as full runtimes. */
export function tunnelModeOf(status?: LocalRuntimeStatus): TunnelMode {
  return status?.mode === 'bridge' || status?.harnessHost === false ? 'bridge' : 'full_runtime'
}

/**
 * Whether a connected device tunnel advertises a given capability.
 * Supports both the explicit `capabilities` array and legacy boolean flags on `status`.
 */
export function tunnelHasCapability(
  status: LocalRuntimeStatus | undefined,
  capability: TunnelCapability,
): boolean {
  if (!status) return false
  if (status.capabilities !== undefined) {
    if (capability === 'harness' && (status.mode === 'bridge' || status.harnessHost === false)) {
      return false
    }

    return status.capabilities.includes(capability)
  }
  switch (capability) {
    case 'cua':
      return status.localCua === true
    case 'browser':
      return status.localBrowser === true
    case 'exec':
      return status.localExec === true
    case 'files':
      return (
        status.localUpload === true ||
        status.localDownload === true ||
        status.fileImport === true ||
        status.localAttachments === true
      )
    case 'harness':
      return status.mode !== 'bridge' && status.harnessHost !== false
  }
}

/** Maps a tunnel stream purpose to its required high-level capability. */
export function capabilityForPurpose(purpose: TunnelPurpose): TunnelCapability | undefined {
  switch (purpose) {
    case 'cua':
      return 'cua'
    case 'browser':
    case 'projectBrowser':
    case 'browserView':
      return 'browser'
    case 'exec':
    case 'terminal':
      return 'exec'
    case 'upload':
    case 'download':
    case 'file':
    case 'attachments':
      return 'files'
    case 'transport':
    case 'control':
    case 'instances':
      return 'harness'
    case 'vnc':
      return undefined
  }
}

export {
  LOCAL_AGENT_PROVIDERS,
  fastChoicesSchema,
  localModelCatalogSchema,
  agentInstanceSchema,
  localAgentInstanceStatusSchema,
} from './agent-status'
export type {
  LocalAgentProvider,
  LocalAgentStatus,
  AgentInstance,
  LocalAgentInstanceStatus,
} from './agent-status'

export function supportsWindowsProjects(status?: LocalRuntimeStatus) {
  return (
    status?.mode === 'full_runtime' &&
    status.harnessHost !== false &&
    status.projectProtocol === 'windows-v1' &&
    status.localExec === true &&
    tunnelHasCapability(status, 'exec')
  )
}

export function supportsBrowserDownload(status?: LocalRuntimeStatus) {
  return (
    status?.browserDownload === true &&
    status.localBrowser === true &&
    status.localDownload === true &&
    tunnelHasCapability(status, 'browser') &&
    tunnelHasCapability(status, 'files')
  )
}
