/** Who would lose reply if the session moved to a runtime: they cannot use its computer. */
export type WorkspaceSelection =
  | { mode: 'root' }
  | { mode: 'worktree'; baseRef?: string; baseRefs?: Record<string, string> }
  | { mode: 'existing'; path: string }

export type ProjectMoveRequest = {
  sourceWorkspaceId?: string
  projectRevision?: number
  operationId: string
  projectId: string
  selection: WorkspaceSelection
}
export type ProjectMoveDestination = {
  required: true
  sourceWorkspaceId?: string
  sameComputer?: boolean
  projects: { id: string; name: string; rootPath: string; revision?: number }[]
  pending?: ProjectMoveRequest
}

export type ConversationMoveCheck = {
  impact?: {
    revision: string
    unchanged?: boolean
    children?: number
    routines?: number
    from?: string
    to: string
    computer?: string
    billing: 'org' | 'personal' | 'api' | 'account'
    account?: string
  }
  computer: { deviceId: string; label: string } | null
  losing: { id: string; name: string }[]
  /** The mover owns or manages that computer, so confirming gives them use of it. */
  canGrant: boolean
  projectDestination?: ProjectMoveDestination
}
