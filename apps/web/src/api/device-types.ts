import type { BoxStatus } from './box-types.ts'
import type { LocalAgentProvider } from './local-agent-providers.ts'

export type { LocalAgentProvider }

export type DeviceIdentity = {
  deviceId: string
  label: string
  createdAt: string
}

export type DeviceExecOutcome =
  'ok' | 'timeout' | 'device_offline' | 'rejected' | 'error' | 'unknown'

export type DeviceExecOrigin = 'user' | 'trigger' | 'automation' | 'database-alert'

export type DeviceExecAuditEntry = {
  id: string
  deviceId: string
  actorUserId: string
  conversationOwnerUserId: string
  origin: DeviceExecOrigin
  teamId: string
  sessionId: string
  conversationTitle: string | null
  command: string
  commandRedacted: boolean
  requestedAt: string
  dispatchedAt: string | null
  finishedAt: string | null
  durationMs: number | null
  outcome: DeviceExecOutcome
  exitCode: number | null
  reason: string | null
}

export type DeviceExecAuditPage = {
  entries: DeviceExecAuditEntry[]
  nextCursor: string | null
}

/** `connecting`: the machine runs but its host has not joined yet. */
export type BoxState = 'creating' | 'connecting' | 'running' | 'paused' | 'error'

export type { BoxAccess, BoxStatus } from './box-types.ts'

export type DeviceMetrics = {
  sampledAt: string
  cpuPercent: number
  memory: { used: number; total: number }
  disk: { used: number; total: number }
}

export type DeviceMetricsStatus = 'offline' | 'unsupported' | 'waiting' | 'stale' | 'live'

/** `teamId` is the page's team: Boxes are listed only inside one. */
export type AgentDeviceListOptions = { metrics?: boolean; teamId?: string }

export type AgentDevice = {
  /** Stable opaque UUID identifying this computer. */
  computerId?: string
  /** Structured target reference metadata for this computer. */
  ref?: {
    kind: 'vps_org' | 'local_device'
    ownerId?: string
    teamId?: string
    deviceId?: string
  }
  metricsStatus?: DeviceMetricsStatus
  metricsReceivedAt?: string | null
  metrics?: DeviceMetrics | null
  deviceId: string
  label: string
  platform: string
  model?: string
  createdAt?: string
  mode?: 'bridge' | 'full_runtime'
  allowLocalExec?: boolean
  online?: boolean
  /** What the viewer may do: 'use' runs its agents; 'manage' also changes it; 'owner' also removes it. */
  access?: 'use' | 'manage' | 'owner'
  /** Who owns it: whoever added a person's computer or created a cloud computer. */
  ownerUserId?: string
  privateComputer?: boolean
  /** For managers: when and from where the host last reported in. */
  lastSeenAt?: string
  lastSeen?: { ip: string; city?: string; country?: string } | null
  box?: BoxStatus
  /** A Box's displays of the viewer's own conversations, besides its own :1. */
  desktops?: { display: number; sessionId: string; title: string }[]
  desktopRuntimeId?: string // The viewer's own computer: the runtime id that opens its screen.
  app?: { version: string; update?: { version: string; ready: boolean } } // The viewer's other computer's Ngertiin Desktop.
  outdated?: 'desktop' | 'cli' // Which Ngertiin on it is older than the backend supports.
  autoInstall?: boolean // Whether it updates itself when idle; absent while it is offline or older.
}

export type AgentDeviceList = {
  devices: AgentDevice[]
  /** False or missing when this backend cannot create Boxes. */
  boxAvailable?: boolean
  /** Whether the viewer may create a Box in the team asked about: its administrators, or each member once with cloud computers. */
  canCreateBox?: boolean
  /** New ones are cloud computers on the organization's own server. */
  cloudComputers?: boolean
}

export type BoxSize = { vcpus: number; memMiB: number }

export type { InstaboxAccount } from '../types/provider-accounts.ts'

/** The team's Box vCPU limit and use, from the backend. */
export type BoxUsage = {
  /** Null when unlimited. */
  limitVcpus: number | null
  /** Whether the limit comes from the team's own subscription. */
  subscribed: boolean
  usedVcpus: number | null
  /** A new Box's default size: the smallest of `sizes`. */
  boxVcpus: number | null
  /** The sizes a new Box can have, smallest first; absent from older backends. */
  sizes?: BoxSize[]
  /** Every Box of the team with its own size; `running` ones count against the limit. */
  boxes?: { sandboxId: string; vcpus: number; running: boolean }[]
  /** The billing service; null when this deployment has none. */
  billingUrl: string | null
}

/** The team's running Box vCPUs and its limit over a range, as a step series. */
export type BoxUsageHistory = {
  from: string
  to: string
  points: { at: string; usedVcpus: number; limitVcpus: number | null }[]
}

/** The billing service's read-only summary for the Billing section. */
export type BillingSummary = {
  plan: {
    vcpus: number
    status: string
    currentPeriodEnd: string | null
    cancelAt: string | null
    card: { brand: string; last4: string } | null
  } | null
  invoices: {
    number: string | null
    total: number
    currency: string
    status: string | null
    created: string | null
    url: string | null
  }[]
}

/** A Host alias from the user's own ~/.ssh/config, offered when connecting a computer over SSH. */
export type SshHost = { alias: string; hostName?: string; user?: string }

/** Why Desktop could not set up a computer over SSH. */
export type SshJoinProblem = 'no-ssh' | 'host-key' | 'auth' | 'unreachable' | 'failed'

/** On success, the joined computer's id when the machine reported it. */
export type SshJoinResult =
  { ok: true; deviceId: string | null } | { ok: false; problem: SshJoinProblem }

export type {
  CliLoginProvider,
  DeviceAgentInstance,
  AgentCliStatus,
  LocalAgentState,
  LocalAgentInstance,
  DevBundleHint,
  LocalAgentLoginState,
  SleepPreferences,
  SleepState,
  LocalRuntimeState,
  LocalRuntimeActivityEntry,
  LocalRuntimeActivityPage,
  LocalShareLevel,
  LocalShareInput,
  LocalAgentShareState,
  ShareApprovalStatus,
  ShareTrustDuration,
  LocalShareTrust,
  SignInAsk,
  LocalShareApproval,
} from './local-device.ts'
