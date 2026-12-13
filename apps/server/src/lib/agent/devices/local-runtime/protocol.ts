import { z } from 'zod'

import { boxMetricsSchema } from '../metrics-schema'

import type { TunnelPurpose } from './tunnel-purpose'

export type { TunnelPurpose }

/** Execution mode advertised by a device tunnel during status handshake. */
export const TUNNEL_MODES = ['bridge', 'full_runtime'] as const
export type TunnelMode = (typeof TUNNEL_MODES)[number]

/** Explicit capability set advertised by a device tunnel. */
export const TUNNEL_CAPABILITIES = ['cua', 'browser', 'files', 'exec', 'harness'] as const
export type TunnelCapability = (typeof TUNNEL_CAPABILITIES)[number]

/** Close code emitted when the user triggers local Panic / Emergency Stop on their Mac. */
export const TUNNEL_STREAM_USER_LOCAL_STOP = 4499

export const LOCAL_AGENT_PROVIDERS = [
  'claude-code',
  'codex',
  'grok',
  'antigravity',
  'opencode',
  'dsh',
  'hermes',
  'pi',
  'muse-code',
] as const

export type LocalAgentProvider = (typeof LOCAL_AGENT_PROVIDERS)[number]

const controlChoicesSchema = z
  .array(
    z.object({
      value: z.string().min(1).max(100),
      name: z.string().max(200),
      // Claude names the level its "default" stands for here.
      description: z.string().max(200).optional(),
    }),
  )
  .max(100)

/** Off and each speed the agent offers (Fast, Ultrafast). Older probes sent on/off as a boolean. */
export const fastChoicesSchema = z.union([
  z.boolean().transform((on) =>
    on
      ? [
          { value: 'on', name: 'On' },
          { value: 'off', name: 'Off' },
        ]
      : [],
  ),
  controlChoicesSchema,
])

const modelControlsSchema = z.object({
  effort: controlChoicesSchema,
  fast: fastChoicesSchema,
  defaultFast: z.string().max(100).optional(),
  defaultEffort: z.string().max(100).optional(),
})

/** What the computer's agent advertises before any conversation. */
export const localModelCatalogSchema = z.object({
  models: z
    .array(
      z.object({
        id: z.string().min(1).max(500),
        name: z.string().min(1).max(200),
        description: z.string().max(1000).optional(),
      }),
    )
    .max(200),
  // Empty on a controls-only report, which names no model to default to.
  defaultModel: z.string().max(500),
  controls: z.record(z.string().max(500), modelControlsSchema),
  /** The runtime offered settings but no model list; its controls sit under `default`. */
  controlsOnly: z.literal(true).optional(),
})

/** One usage window as Anthropic or ChatGPT reports it. A window that does not
 *  fit becomes null rather than failing: the good windows beside it still count. */
const usageWindowSchema = z
  .object({
    utilization: z.number().optional(),
    resets_at: z.string().max(60).nullable().optional(),
    used_percent: z.number().optional(),
    limit_window_seconds: z.number().optional(),
    reset_after_seconds: z.number().optional(),
  })
  .nullable()
  .catch(null)

const localUsageSchema = z.object({
  five_hour: usageWindowSchema.optional(),
  seven_day: usageWindowSchema.optional(),
  seven_day_opus: usageWindowSchema.optional(),
  seven_day_sonnet: usageWindowSchema.optional(),
  plan_type: z.string().max(60).optional(),
  rate_limit: z
    .object({
      primary_window: usageWindowSchema.optional(),
      secondary_window: usageWindowSchema.optional(),
    })
    .nullable()
    .optional(),
})

/** One agent the computer is running right now; absent from `agents` when it is not. */
const localAgentStatusSchema = z.object({
  cli: z.object({
    installed: z.boolean(),
    loggedIn: z.boolean().nullable(),
    /** Signed in with an API key rather than an account; never the key itself. */
    apiKey: z.boolean().optional().catch(undefined),
    /** A configured model provider takes precedence over the CLI account. */
    customProvider: z.boolean().optional().catch(undefined),
    credentialExpiresAt: z.string().max(40).datetime().optional().catch(undefined),
    /** An added agent's CLI being installed by the computer, or why that failed. */
    installing: z.boolean().optional().catch(undefined),
    installError: z.string().max(500).optional().catch(undefined),
  }),
  version: z.string().max(200).optional(),
  // Never fatal, like usage: a catalog over its bounds costs the model picker,
  // not the computer's presence.
  models: localModelCatalogSchema.optional().catch(undefined),
  /** The provider's own usage body, as the computer read it with its own
   *  credential, narrowed to the fields runtime-quota normalizes. Unknown keys
   *  are stripped rather than rejected: a provider may add a window, and this
   *  must not be a way to relay anything else to the rest of the team. */
  // Never fatal: usage is decoration, and a reading that does not fit must not
  // cost the computer its whole heartbeat.
  usage: localUsageSchema.optional().catch(undefined),
  /** When that computer read it. Codex reports its windows as offsets from the
   *  moment it was asked, so normalizing against anything else drifts. */
  usageAt: z.string().max(40).optional().catch(undefined),
  /** The account whose quota it spends, as a hash only that computer can make. */
  accountKey: z.optional(z.string().regex(/^[0-9a-f]{16}$/u)).catch(undefined),
})

export type LocalAgentStatus = z.infer<typeof localAgentStatusSchema>

export const agentInstanceSchema = z.object({
  instanceId: z.string().uuid(),
  provider: z.enum(LOCAL_AGENT_PROVIDERS),
  label: z.string().trim().min(1).max(200),
  /** Pending until its first sign-in; only ready agents are listed. Absent from older hosts. */
  state: z.enum(['pending', 'ready']).optional(),
})
export type AgentInstance = z.infer<typeof agentInstanceSchema>
export const localAgentInstanceStatusSchema = localAgentStatusSchema.merge(agentInstanceSchema)
export type LocalAgentInstanceStatus = z.infer<typeof localAgentInstanceStatusSchema>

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
  localUpload: z.boolean().optional(),
  localDownload: z.boolean().optional(),
  localMetrics: z.boolean().optional(),
  localTerminal: z.boolean().optional(),
  localCua: z.boolean().optional(),
  /** This computer's Desktop drives its workspace browser tabs for `local_browser`. */
  localBrowser: z.boolean().optional(),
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
