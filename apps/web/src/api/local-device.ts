import type { LocalAgentProvider } from './local-agent-providers.ts'

/** The agents this app signs in itself, through their own CLI login; the rest sign in from Ngertiin. */
export type CliLoginProvider = 'claude-code' | 'codex'

/** One more agent of a provider on a device. `runtimeId` is the catalog's RuntimeInstance.id. */
export type DeviceAgentInstance = {
  instanceId: string
  provider: LocalAgentProvider
  label: string
  runtimeId: string
  /** Exists only once signed in; until then the Box holds it pending. */
  state?: 'pending'
}

export type AgentCliStatus =
  | { installed: false }
  | {
      installed: true
      path: string
      version?: string
      loggedIn: boolean | null
      account?: string
      plan?: string
      /** Signed in with an API key, or the host of a custom provider, rather than an account. */
      apiKey?: true
      customProvider?: string
      /** Lives inside an app bundle, which updates it. */
      bundled?: true
    }

export type LocalAgentState = {
  available: boolean
  online: boolean
  error?: string
  cli: AgentCliStatus | null
}

/** One added agent of a provider on this computer, as its host reports it. */
export type LocalAgentInstance = {
  instanceId: string
  provider: LocalAgentProvider
  label: string
  workspace: string | null
} & LocalAgentState

/** Only for an unpackaged app with no local agent bundle: what `bun run dev` is doing about it. */
export type DevBundleHint =
  { state: 'preparing' } | { state: 'failed'; reason: string } | { state: 'missing' }

export type LocalAgentLoginState = {
  state: 'idle' | 'waiting' | 'checking' | 'connected' | 'failed' | 'cancelled'
  url?: string
  userCode?: string
  error?: string
}

export type SleepPreferences = { mode: 'off' | 'tasks' | 'host'; onlyOnAC: boolean }
export type SleepState = SleepPreferences & {
  supported: boolean
  active: boolean
  reason: 'unsupported' | 'off' | 'battery' | 'signed-out' | 'idle' | 'active'
}

export type LocalRuntimeState = {
  detectionDisabled?: boolean
  sleepPrevention?: SleepState
  claudeLogin?: LocalAgentLoginState
  codexLogin?: LocalAgentLoginState
  agents: Record<LocalAgentProvider, LocalAgentState>
  /** The added agents of this computer, in the order its host keeps them. */
  instances?: LocalAgentInstance[]
  workspace: string | null
  userId: string | null
  /** This computer's own connection to Ngertiin, while someone is signed in. */
  connection?: 'online' | 'reconnecting' | 'superseded' | 'revoked'
  customProviders?: Partial<Record<CliLoginProvider, { baseUrl: string; models: string[] }>>
  deviceId?: string
  devBundle?: DevBundleHint
}

export type LocalRuntimeActivityEntry = {
  id: string
  teamId: string
  sessionId: string
  conversationTitle: string | null
  actorUserId: string
  actorName: string | null
  firstServedAt: string
  lastServedAt: string
  turns: number
}

export type LocalRuntimeActivityPage = {
  entries: LocalRuntimeActivityEntry[]
  nextCursor: string | null
}

/** How far an owner lets teammates use their own computer's Local Agent. */
export type LocalShareLevel = 'off' | 'approve' | 'full'

/**
 * Who a computer is shared with in one team, and how far. `managerIds` also manage it; only its
 * owner sends them, and leaving them out keeps them.
 */
export type LocalShareInput = {
  level: LocalShareLevel
  everyone: boolean
  userIds: string[]
  managerIds?: string[]
}

/** A computer's share in one team and its managers. */
export type LocalAgentShareState = {
  share: LocalShareInput
  /** Absent from older backends. */
  managerIds?: string[]
}

/** A teammate's conversation waiting for the owner's answer before it runs on their computer. */
/** Where a person's own conversation stands with the owner of a shared computer; null when never asked. */
export type ShareApprovalStatus = 'pending' | 'approved' | 'denied' | null

/** How long approving also trusts the teammate on this computer: their next conversations run unasked. */
export type ShareTrustDuration = '8h' | 'always'

/** A teammate the owner trusts on their computer; `expiresAt` null until taken back. */
export type LocalShareTrust = { actorId: string; expiresAt: string | null }

/** Who was asked to sign an agent in, or reminded to approve; a repeat notifies nobody. */
export type SignInAsk = { askedName: string; notified: boolean }

export type LocalShareApproval = {
  id: string
  deviceId: string
  deviceLabel: string
  sessionId: string
  /** The waiting conversation's title, when it has one. */
  title?: string
  actorId: string
  requestedAt: string
}
