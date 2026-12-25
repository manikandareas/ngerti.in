import type { ProjectMoveDialogProps } from './ProjectMoveDialog'
import type { AgentDevice } from '../../../api/device-types'
import type { RuntimeInstance, RuntimeQuota } from '../../../types/runtime'

export type RuntimeControl = {
  /** Lets the selector ask each agent whether an update is available. */
  teamId?: string
  /** A team agent's update can be started from the list: the viewer administers the team. */
  canUpdateTeamAgents?: boolean
  value: {
    id?: string
    provider: RuntimeInstance['provider']
    label: string
    status?: RuntimeInstance['status']
    connectionId?: string
    keyState?: 'checking' | 'unavailable'
    canManageKey?: boolean
    /** A managed Computer can accept this message while its model catalog is offline. */
    computerPending?: true
    modelUnavailable?: boolean
    needsCatalog?: boolean
  } | null
  options?: RuntimeInstance[]
  /** The open conversation: a teammate's computer may still be asking its owner about it. */
  sessionId?: string
  /** Its share approval, already watched by the conversation; null when its queued messages
   *  say it instead of the composer's banner. */
  shareApproval?: 'pending' | 'denied' | null
  /** Provider usage per runtime id, for the trigger and the list. */
  quotas?: ReadonlyMap<string, RuntimeQuota>
  /** Picks the agent: the one a new conversation starts on, or — for an open
   *  conversation — the one it moves to. Absent, the list still shows each agent's
   *  state and fixes, with nothing to pick. */
  onSelect?: (runtimeId: string, access?: AgentDevice['access']) => void
  /** Nothing can be picked right now (a turn is streaming, or a move is in flight). */
  selectDisabled?: boolean
  /** The runtime this conversation is bound to is disabled or gone. */
  unavailable?: boolean
  /** A group chat's: no runtime of its own, only a member Bot whose computer is offline (#3308). */
  offlineAgent?: string
  loading?: boolean
  error?: string | null
  onSettings?: () => void
  /** New conversation: add a team agent in place, without leaving the conversation. */
  onAddAgent?: () => void
  /** New conversation, and the team has no agent to run: sending sets one up, the draft waits. */
  onConnectAgent?: () => void
  setupIssue?: string
  /** When composing inside a Project, the computer is pinned and only its eligible AI providers are offered. */
  lockedComputer?: { label: string }
  /** A pick that needs the user's go-ahead before it takes effect. */
  projectMove?: ProjectMoveDialogProps
  confirm?: {
    title: string
    description: string
    sharedComputerDocs?: boolean
    confirmLabel: string
    onConfirm: () => void
    onCancel: () => void
  }
}
