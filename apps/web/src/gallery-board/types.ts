export type BoardVisibility = 'team' | 'private'
export type ColumnCategory = 'backlog' | 'unstarted' | 'started' | 'review' | 'done' | 'canceled'
export type TicketPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none'
export type ExecutionState = 'idle' | 'waiting_deps' | 'queued' | 'running' | 'blocked' | 'done'
export type CardStage = 'work' | 'review'
export type AvatarTone = 'sand' | 'peach' | 'rose' | 'lilac' | 'sky' | 'mint' | 'sage' | 'slate'

export interface BotActor {
  id: string
  name: string
  role: 'chief' | 'worker' | 'reviewer'
  initials: string
  avatarTone: AvatarTone
  runtimeLabel: string
}

export interface TeamMember {
  id: string
  name: string
  initials: string
  avatarTone: AvatarTone
}

export interface ProjectRef {
  id: string
  name: string
  repo: string
}

export interface ArtifactFile {
  id: string
  name: string
  size: string
}

export interface Board {
  id: string
  name: string
  keyPrefix: string
  visibility: BoardVisibility
  defaultProjectId: string | null
  starred: boolean
  nextNumber: number
}

export interface BoardColumn {
  id: string
  boardId: string
  name: string
  category: ColumnCategory
  order: number
  autoStart: boolean
}

export interface TicketComment {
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

export interface BoardCard {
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

export const BOTS: BotActor[] = [
  {
    id: 'bot-chief',
    name: 'Chief of Staff',
    role: 'chief',
    initials: 'CS',
    avatarTone: 'lilac',
    runtimeLabel: 'Claude Opus · Chief',
  },
  {
    id: 'bot-dev',
    name: 'DevBot',
    role: 'worker',
    initials: 'DB',
    avatarTone: 'sky',
    runtimeLabel: 'Codex · Mac Studio',
  },
  {
    id: 'bot-review',
    name: 'ReviewBot',
    role: 'reviewer',
    initials: 'RB',
    avatarTone: 'mint',
    runtimeLabel: 'Claude Sonnet · QA',
  },
  {
    id: 'bot-ops',
    name: 'OpsBot',
    role: 'worker',
    initials: 'OB',
    avatarTone: 'sand',
    runtimeLabel: 'OpenCode · Linux',
  },
]

export const MEMBERS: TeamMember[] = [
  { id: 'u-vito', name: 'Vito Manik', initials: 'VM', avatarTone: 'sky' },
  { id: 'u-jonas', name: 'Jonas Weber', initials: 'JW', avatarTone: 'slate' },
  { id: 'u-lea', name: 'Lea Braun', initials: 'LB', avatarTone: 'peach' },
  { id: 'u-tom', name: 'Tom Fischer', initials: 'TF', avatarTone: 'sage' },
]

export const PROJECTS: ProjectRef[] = [
  { id: 'proj-checkout', name: 'Checkout revamp', repo: 'ngertiin/checkout-web' },
  { id: 'proj-core', name: 'Ngertiin Core', repo: 'ngertiin/server' },
  { id: 'proj-mobile', name: 'Mobile App', repo: 'ngertiin/mobile' },
  { id: 'proj-marketing', name: 'Marketing Site', repo: 'ngertiin/www' },
]

export const INITIAL_BOARDS: Board[] = [
  {
    id: 'board-sprint',
    name: 'Sprint 12',
    keyPrefix: 'NW',
    visibility: 'team',
    defaultProjectId: 'proj-checkout',
    starred: true,
    nextNumber: 235,
  },
  {
    id: 'board-ops',
    name: 'Platform & Infra',
    keyPrefix: 'OPS',
    visibility: 'team',
    defaultProjectId: 'proj-core',
    starred: false,
    nextNumber: 42,
  },
  {
    id: 'board-private',
    name: 'My Scratchpad',
    keyPrefix: 'ME',
    visibility: 'private',
    defaultProjectId: null,
    starred: false,
    nextNumber: 12,
  },
]

export const INITIAL_COLUMNS: BoardColumn[] = [
  { id: 'col-todo', boardId: 'board-sprint', name: 'Todo', category: 'unstarted', order: 1000, autoStart: false },
  { id: 'col-progress', boardId: 'board-sprint', name: 'In Progress', category: 'started', order: 2000, autoStart: true },
  { id: 'col-review', boardId: 'board-sprint', name: 'In Review', category: 'review', order: 3000, autoStart: false },
  { id: 'col-done', boardId: 'board-sprint', name: 'Done', category: 'done', order: 4000, autoStart: false },

  { id: 'col-ops-triage', boardId: 'board-ops', name: 'Triage', category: 'backlog', order: 1000, autoStart: false },
  { id: 'col-ops-active', boardId: 'board-ops', name: 'Executing', category: 'started', order: 2000, autoStart: true },
  { id: 'col-ops-done', boardId: 'board-ops', name: 'Shipped', category: 'done', order: 3000, autoStart: false },

  { id: 'col-priv-ideas', boardId: 'board-private', name: 'Ideas', category: 'backlog', order: 1000, autoStart: false },
  { id: 'col-priv-focus', boardId: 'board-private', name: 'Focus', category: 'started', order: 2000, autoStart: true },
  { id: 'col-priv-done', boardId: 'board-private', name: 'Done', category: 'done', order: 3000, autoStart: false },
]

export const INITIAL_CARDS: BoardCard[] = [
  {
    id: 'card-101',
    boardId: 'board-sprint',
    columnId: 'col-review',
    order: 1000,
    key: 'NW-101',
    title: 'Reset password flow issue',
    instruction:
      'Users who signed up with Google but later added a password cannot reset it. Investigate token verification in the auth callback, add a regression test, and publish the patch summary.',
    priority: 'low',
    projectId: 'proj-checkout',
    assigneeBotId: 'bot-dev',
    reviewerBotId: 'bot-review',
    dependencyIds: [],
    requiredArtifactName: 'password-reset-report.md',
    executionState: 'running',
    stage: 'review',
    workSessionId: 'task-842',
    reviewSessionId: 'task-849',
    blocker: null,
    reviewFeedback: null,
    summary: 'Fixed hybrid OAuth + credential password reset lookup and added 3 integration tests.',
    artifacts: [{ id: 'art-1', name: 'password-reset-report.md', size: '4.2 KB' }],
    createdAt: '3 days ago',
    createdBy: 'Jonas Weber',
    comments: [
      {
        id: 'c-1',
        kind: 'activity',
        authorType: 'user',
        authorId: 'u-jonas',
        authorName: 'Jonas Weber',
        authorInitials: 'JW',
        authorTone: 'slate',
        body: 'created the ticket',
        createdAt: '3 days ago',
      },
      {
        id: 'c-2',
        kind: 'activity',
        authorType: 'bot',
        authorId: 'bot-dev',
        authorName: 'DevBot',
        authorInitials: 'DB',
        authorTone: 'sky',
        body: 'submitted deliverables (password-reset-report.md) → moved to In Review',
        createdAt: '2 hours ago',
      },
      {
        id: 'c-3',
        kind: 'comment',
        authorType: 'user',
        authorId: 'u-lea',
        authorName: 'Lea Braun',
        authorInitials: 'LB',
        authorTone: 'peach',
        body: 'I reproduced this on staging earlier — @ReviewBot please double-check the expired token edge case too.',
        createdAt: '1 hour ago',
      },
      {
        id: 'c-4',
        kind: 'comment',
        authorType: 'bot',
        authorId: 'bot-review',
        authorName: 'ReviewBot',
        authorInitials: 'RB',
        authorTone: 'mint',
        body: 'Checking the expired token path in `Checkout revamp` worktree now. Will approve or request changes shortly.',
        createdAt: '40m ago',
      },
    ],
  },
  {
    id: 'card-214',
    boardId: 'board-sprint',
    columnId: 'col-todo',
    order: 1000,
    key: 'NW-214',
    title: 'Add the launch banner to the marketing site',
    instruction: 'Add a dismissible top announcement banner for the v2 launch with UTM tracking on the CTA.',
    priority: 'medium',
    projectId: 'proj-marketing',
    assigneeBotId: 'bot-dev',
    reviewerBotId: 'bot-review',
    dependencyIds: [],
    requiredArtifactName: 'launch-banner-preview.png',
    executionState: 'idle',
    stage: 'work',
    workSessionId: null,
    reviewSessionId: null,
    blocker: null,
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Oct 2',
    createdBy: 'Vito Manik',
    comments: [
      {
        id: 'c-214-1',
        kind: 'activity',
        authorType: 'user',
        authorId: 'u-vito',
        authorName: 'Vito Manik',
        authorInitials: 'VM',
        authorTone: 'sky',
        body: 'created the ticket',
        createdAt: 'Oct 2',
      },
    ],
  },
  {
    id: 'card-209',
    boardId: 'board-sprint',
    columnId: 'col-todo',
    order: 2000,
    key: 'NW-209',
    title: 'Currency rounding in annual invoices',
    instruction: 'Fix off-by-one-cent rounding discrepancies when prorating annual seats in EUR and IDR.',
    priority: 'urgent',
    projectId: 'proj-checkout',
    assigneeBotId: null,
    reviewerBotId: 'bot-review',
    dependencyIds: [],
    requiredArtifactName: null,
    executionState: 'idle',
    stage: 'work',
    workSessionId: null,
    reviewSessionId: null,
    blocker: null,
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Sep 28',
    createdBy: 'Vito Manik',
    comments: [],
  },
  {
    id: 'card-197',
    boardId: 'board-sprint',
    columnId: 'col-todo',
    order: 3000,
    key: 'NW-197',
    title: 'Publish launch announcement post',
    instruction: 'Depends on the launch banner being live first. Draft and publish the changelog announcement.',
    priority: 'low',
    projectId: 'proj-marketing',
    assigneeBotId: 'bot-chief',
    reviewerBotId: null,
    dependencyIds: ['card-214'],
    requiredArtifactName: null,
    executionState: 'waiting_deps',
    stage: 'work',
    workSessionId: null,
    reviewSessionId: null,
    blocker: null,
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Sep 24',
    createdBy: 'Vito Manik',
    comments: [],
  },
  {
    id: 'card-230',
    boardId: 'board-sprint',
    columnId: 'col-progress',
    order: 1000,
    key: 'NW-230',
    title: 'Export guide for the help center',
    instruction: 'Generate markdown + screenshots explaining CSV and JSON exports for workspace admins.',
    priority: 'medium',
    projectId: 'proj-marketing',
    assigneeBotId: 'bot-dev',
    reviewerBotId: 'bot-review',
    dependencyIds: [],
    requiredArtifactName: 'export-guide.md',
    executionState: 'running',
    stage: 'work',
    workSessionId: 'task-901',
    reviewSessionId: null,
    blocker: null,
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Sep 30',
    createdBy: 'Vito Manik',
    comments: [],
  },
  {
    id: 'card-201',
    boardId: 'board-sprint',
    columnId: 'col-progress',
    order: 2000,
    key: 'NW-201',
    title: 'Proration when teams add seats mid-month',
    instruction: 'Ensure Stripe invoice items calculate exact remaining days when seat count increases mid-cycle.',
    priority: 'urgent',
    projectId: 'proj-checkout',
    assigneeBotId: 'bot-ops',
    reviewerBotId: null,
    dependencyIds: [],
    requiredArtifactName: null,
    executionState: 'blocked',
    stage: 'work',
    workSessionId: 'task-877',
    reviewSessionId: null,
    blocker: 'Need Stripe test webhook signing secret to verify invoice.upcoming payload.',
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Sep 23',
    createdBy: 'Jonas Weber',
    comments: [
      {
        id: 'c-201-1',
        kind: 'comment',
        authorType: 'bot',
        authorId: 'bot-ops',
        authorName: 'OpsBot',
        authorInitials: 'OB',
        authorTone: 'sand',
        body: 'Blocked: Need Stripe test webhook signing secret to verify `invoice.upcoming` payload. @Vito Manik can you provide it or resume with mock fixtures?',
        createdAt: '3 hours ago',
      },
    ],
  },
  {
    id: 'card-160',
    boardId: 'board-sprint',
    columnId: 'col-done',
    order: 1000,
    key: 'NW-160',
    title: 'Dark mode for the dashboard',
    instruction: 'Align dashboard chart surfaces and tooltips with Ngertiin semantic design tokens.',
    priority: 'medium',
    projectId: 'proj-core',
    assigneeBotId: 'bot-dev',
    reviewerBotId: 'bot-review',
    dependencyIds: [],
    requiredArtifactName: 'dashboard-tokens-diff.md',
    executionState: 'done',
    stage: 'work',
    workSessionId: 'task-790',
    reviewSessionId: 'task-795',
    blocker: null,
    reviewFeedback: null,
    summary: 'Migrated all dashboard surfaces to semantic tokens and verified light + dark themes.',
    artifacts: [{ id: 'art-160', name: 'dashboard-tokens-diff.md', size: '6.8 KB' }],
    createdAt: 'Sep 12',
    createdBy: 'Vito Manik',
    comments: [],
  },
  {
    id: 'card-ops-41',
    boardId: 'board-ops',
    columnId: 'col-ops-triage',
    order: 1000,
    key: 'OPS-41',
    title: 'Rotate MongoDB staging credentials',
    instruction: 'Verify zero-downtime secret rotation across server replicas.',
    priority: 'high',
    projectId: 'proj-core',
    assigneeBotId: 'bot-ops',
    reviewerBotId: null,
    dependencyIds: [],
    requiredArtifactName: null,
    executionState: 'idle',
    stage: 'work',
    workSessionId: null,
    reviewSessionId: null,
    blocker: null,
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Today',
    createdBy: 'Vito Manik',
    comments: [],
  },
  {
    id: 'card-priv-11',
    boardId: 'board-private',
    columnId: 'col-priv-ideas',
    order: 1000,
    key: 'ME-11',
    title: 'Draft personal Q3 architecture notes',
    instruction: 'Private board ticket — only visible to me, with my own custom columns.',
    priority: 'low',
    projectId: null,
    assigneeBotId: null,
    reviewerBotId: null,
    dependencyIds: [],
    requiredArtifactName: null,
    executionState: 'idle',
    stage: 'work',
    workSessionId: null,
    reviewSessionId: null,
    blocker: null,
    reviewFeedback: null,
    summary: null,
    artifacts: [],
    createdAt: 'Today',
    createdBy: 'Vito Manik',
    comments: [],
  },
]
