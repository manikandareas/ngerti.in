export type BoardVisibility = 'team' | 'private'
export type ColumnCategory = 'backlog' | 'unstarted' | 'started' | 'review' | 'done' | 'canceled'
export type TicketPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none'
export type ExecutionState = 'idle' | 'waiting_deps' | 'queued' | 'running' | 'blocked' | 'done'
export type CardStage = 'work' | 'review'
export type AvatarTone = 'sand' | 'peach' | 'rose' | 'lilac' | 'sky' | 'mint' | 'sage' | 'slate'

export type BotActor = {
  id: string
  name: string
  role: 'chief' | 'worker' | 'reviewer'
  initials: string
  avatarTone: AvatarTone
  runtimeLabel: string
}

export type TeamMember = {
  id: string
  name: string
  initials: string
  avatarTone: AvatarTone
}

export type ProjectRef = {
  id: string
  name: string
  repo: string
}

export type ArtifactFile = {
  id: string
  name: string
  size: string
}

export type Board = {
  id: string
  name: string
  keyPrefix: string
  visibility: BoardVisibility
  defaultProjectId: string | null
  starred: boolean
  nextNumber: number
}

export type BoardColumn = {
  id: string
  boardId: string
  name: string
  category: ColumnCategory
  order: number
  autoStart: boolean
}

export type TicketComment = {
  id: string
  kind: 'comment' | 'activity'
  authorType: 'user' | 'bot' | 'system'
  authorId: string
  authorName: string
  authorInitials: string
  authorTone: AvatarTone
  body: string
  createdAt: string
}

export type BoardCard = {
  id: string
  boardId: string
  columnId: string
  order: number
  key: string
  title: string
  instruction: string
  priority: TicketPriority
  projectId: string | null
  assigneeBotId: string | null
  reviewerBotId: string | null
  dependencyIds: string[]
  requiredArtifactName: string | null
  executionState: ExecutionState
  stage: CardStage
  workSessionId: string | null
  reviewSessionId: string | null
  blocker: string | null
  reviewFeedback: string | null
  summary: string | null
  artifacts: ArtifactFile[]
  createdAt: string
  createdBy: string
  starred?: boolean
  comments: TicketComment[]
}

export {
  BOTS,
  MEMBERS,
  PROJECTS,
  INITIAL_BOARDS,
  INITIAL_COLUMNS,
  INITIAL_CARDS,
} from './boardFixtures.ts'
