// Gallery-only data and in-memory transport. No requests reach the workspace backend.
import '../workspace-client'

import {
  EMPTY_CREDENTIAL_ACCESS,
  EMPTY_CREDENTIAL_OPTIONS,
} from '../components/agent/panel/constants'
import { workspaceRuntimeStreams } from '../workspace-runtime-streams'
import { newPixelAvatarId } from '../lib/botAvatars'
import type {
  AgentConversation,
  AgentConversationDetail,
  AgentPersistedMessage,
  AgentJournalEvent,
  AgentMemoryItem,
  AgentTrigger,
  ChannelAgent,
  ConversationAccessState,
  TeamSkillSummary,
  TeamSkillMetadata,
} from '../api'
import type { RuntimeInstance } from '../types/runtime'
import type { AtlasTeam, UserInfo } from '../types'

export const TEAM = 'secondary-sidebar-gallery'
export const USER: UserInfo = {
  id: 'gallery-user',
  name: 'Alex Morgan',
  username: 'alex',
  email: 'alex@example.invalid',
}
export const TEAM_INFO: AtlasTeam = { id: TEAM, name: 'Studio North', role: 'ADMINISTRATOR' }
export const BOT = 'gallery-bot'
export const DM = 'gallery-dm'
export const GROUP = 'gallery-group'
export const TASK = 'gallery-task'
export const BOT_TASK = 'gallery-bot-task'
const NOW = Date.now()

export const iso = (minutes = 0) => new Date(NOW - minutes * 60_000).toISOString()
const member = { ...USER, role: 'ADMINISTRATOR', joinedAt: iso(50000) }
const teammates = [
  { id: 'gallery-jamie', name: 'Jamie Chen', username: 'jamie', email: 'jamie@example.invalid' },
  { id: 'gallery-priya', name: 'Priya Raman', username: 'priya', email: 'priya@example.invalid' },
  { id: 'gallery-sam', name: 'Sam Okafor', username: 'sam', email: 'sam@example.invalid' },
].map((person) => ({ ...person, role: 'EDITOR' as const, joinedAt: iso(20000) }))
// Who each chat is shared with, changed by the Share card.
const accessStates = new Map<string, ConversationAccessState>()

function accessOf(id: string) {
  if (!accessStates.has(id))
    accessStates.set(id, {
      participants: [{ ...USER, isOwner: true, role: 'owner' }],
      generalAccess: 'none',
    })

  return accessStates.get(id)!
}
function setAccess(id: string, change: Partial<ConversationAccessState>) {
  accessStates.set(id, { ...accessOf(id), ...change })

  return accessOf(id)
}
const credentialOptions = {
  ...EMPTY_CREDENTIAL_OPTIONS,
  githubInstallations: [
    {
      installationId: 'demo-github',
      accountLogin: 'studio-north',
      accountType: 'Organization' as const,
    },
  ],
  devices: [{ deviceId: 'demo-box', label: 'Studio Box', platform: 'linux', available: true }],
  composioConnections: [{ id: 'demo-notion', label: 'Notion', logo: '', scope: 'team' as const }],
}
const credentialSelection = {
  ...EMPTY_CREDENTIAL_ACCESS,
  githubInstallationIds: ['demo-github'],
  deviceIds: ['demo-box'],
}
const workspace = {
  kind: 'folder',
  path: '/workspaces/studio/website',
  runtimeId: 'rt-codex',
  projectId: 'project-1',
  workspaceId: 'workspace-1',
  computer: { ownerId: USER.id, deviceId: 'demo-box' },
  state: 'ready',
} as const
const request = {
  id: 'question-1',
  category: 'choice',
  question: 'Should we include the mobile layout in this release?',
  options: ['Yes, include mobile', 'Desktop only'],
  askedAt: iso(3),
  status: 'open',
} as const
const base = (sessionId: string, title: string): AgentConversation => ({
  sessionId,
  teamId: TEAM,
  title,
  firstMessage: 'Review the release and prepare a report.',
  messageCount: 3,
  createdAt: iso(300),
  lastActiveAt: iso(1),
  isOwner: true,
  canManage: true,
  canArchive: true,
  owner: USER,
  agentRuntime: 'codex',
  runtimeId: 'rt-codex',
  credentialAccess: credentialSelection,
})
const bot = {
  ...base(BOT, 'Aria'),
  avatar: newPixelAvatarId(BOT),
  avatarBackground: 'peach',
  instructions:
    'Review new changes each morning. Summarize important findings, verify results, and ask before publishing.',
  workspace,
  inputRequests: [{ ...request, options: [...request.options] }],
  runtimeState: {
    state: 'idle',
    canOpenDesktop: true,
    asyncTasks: { report: { id: 'report', name: 'Prepare release report', state: 'running' } },
  },
} satisfies AgentConversation
const second = {
  ...base('gallery-bot-2', 'Atlas'),
  avatar: newPixelAvatarId('gallery-bot-2'),
  avatarBackground: 'sky',
  agentRuntime: 'claude-code',
} satisfies AgentConversation

export const AGENTS: ChannelAgent[] = [bot, second].map((row) => ({
  sessionId: row.sessionId,
  title: row.title,
  ownerId: USER.id,
  avatar: row.avatar,
  avatarBackground: row.avatarBackground,
  provider: row.agentRuntime,
  presence: { state: 'online' },
}))
// The Group Chat's Bots, as the Share card adds and removes them.
let groupAgents = AGENTS
const faces = AGENTS.map(({ sessionId, title, avatar, avatarBackground, provider }) => ({
  id: sessionId,
  name: title,
  agent: { avatar, avatarBackground, provider },
}))
const changes: AgentConversation['linkedResources'] = [
  {
    id: 'pull-1',
    provider: 'github',
    repository: 'studio/website',
    number: 42,
    title: 'Improve responsive navigation',
    url: 'https://example.invalid/pull/42',
    state: 'open',
    linkedAt: iso(9),
  },
  {
    id: 'pull-2',
    provider: 'github',
    repository: 'studio/website',
    number: 39,
    title: 'Update design tokens',
    url: 'https://example.invalid/pull/39',
    state: 'merged',
    linkedAt: iso(15),
  },
  {
    id: 'issue-1',
    provider: 'linear',
    title: 'Verify accessibility',
    url: 'https://example.invalid/issue/UX-15',
    state: 'In progress',
    stateType: 'started',
    linkedAt: iso(30),
  },
]
const task = {
  ...base(TASK, 'Release readiness review'),
  workspace,
  linkedResources: changes,
  inputRequests: [{ ...request, id: 'question-task', options: [...request.options] }],
  runtimeState: {
    state: 'idle',
    schemaVersion: 2,
    phase: 'background_tools',
    tools: [
      {
        id: 'tool-1',
        terminal: {
          terminalId: 'term-1',
          status: 'running',
          command: 'pnpm build',
          output: 'Compiling…\n✓ 46 modules transformed',
        },
      },
    ],
    asyncTasks: { review: { id: 'review', name: 'Accessibility review', state: 'running' } },
  },
} satisfies AgentConversation
let conversations: AgentConversation[] = [
  bot,
  second,
  task,
  {
    ...task,
    sessionId: BOT_TASK,
    title: 'Review homepage release',
    parentSessionId: BOT,
    inputRequests: [],
  },
  {
    ...base('gallery-sub-1', 'Review responsive breakpoints'),
    parentSessionId: TASK,
    runtimeState: { state: 'active', phase: 'running' },
  },
  {
    ...base('gallery-sub-2', 'Draft release notes'),
    parentSessionId: TASK,
    runtimeState: { state: 'idle' },
  },
  {
    ...base('gallery-sub-3', 'Check weekly metrics'),
    parentSessionId: BOT,
    runtimeState: { state: 'idle' },
  },
  { ...base(DM, 'Aria'), kind: 'channel', faces: faces.slice(0, 1), agentSessionIds: [BOT] },
  {
    ...base(GROUP, 'Release team'),
    kind: 'channel',
    group: true,
    faces,
    agentSessionIds: AGENTS.map((a) => a.sessionId),
  },
]
const message = (id: string, role: 'user' | 'assistant', text: string, agent?: ChannelAgent) => ({
  id,
  role,
  parts: [{ type: 'text', text }],
  createdAt: iso(id.endsWith('1') ? 15 : 9),
  metadata: {
    version: 1 as const,
    sender: {
      type: agent ? ('agent' as const) : ('user' as const),
      id: agent?.sessionId ?? USER.id,
      displayName: agent?.title ?? USER.name,
      agentRuntime: agent?.provider,
    },
    source: agent ? ('agent.thread' as const) : ('ngertiin' as const),
    sentAt: iso(9),
    ...(agent ? { sourceSessionId: agent.sessionId } : {}),
  },
})
const posts: AgentPersistedMessage[] = [
  message('m1', 'user', 'Can you review the latest release and prepare a short readiness report?'),
  message(
    'm2',
    'assistant',
    'I reviewed the changes and found two items to verify. The release notes are ready; the accessibility check is still running.',
    AGENTS[0],
  ),
  message(
    'm3',
    'assistant',
    'I can include the mobile layout as well. Let me know which scope you prefer.',
    AGENTS[1],
  ),
]
const detail = (id: string): AgentConversationDetail => ({
  ...(conversations.find((row) => row.sessionId === id) ?? base(id, 'Sample task')),
  messages:
    id === GROUP
      ? posts
      : id === DM
        ? posts.map((post, index) =>
            index === 2
              ? { ...post, metadata: message('m3', 'assistant', '', AGENTS[0]).metadata }
              : post,
          )
        : posts.map((post, index) =>
            index === 2 && id === TASK
              ? {
                  ...post,
                  parts: [
                    ...post.parts,
                    {
                      type: 'tool',
                      toolName: 'request_user_decision',
                      toolCallId: 'question-task',
                      state: 'input-available',
                      input: {
                        question: request.question,
                        options: request.options,
                        category: 'choice',
                      },
                    },
                  ],
                }
              : post,
          ),
  messagesFirstIndex: 0,
  transcriptUpdatedAt: iso(1),
  timelineEvents: [],
})
const runtimes: RuntimeInstance[] = [
  {
    id: 'rt-codex',
    provider: 'codex',
    label: 'Codex · Studio',
    kind: 'managed',
    status: 'active',
    createdAt: iso(50000),
    image: 'ngertiin/codex:latest',
  },
  {
    id: 'rt-claude',
    provider: 'claude-code',
    label: 'Claude Code',
    kind: 'external',
    status: 'active',
    createdAt: iso(50000),
  },
  {
    id: 'rt-pi',
    provider: 'pi',
    label: 'Pi · Research',
    kind: 'managed',
    status: 'disabled',
    createdAt: iso(50000),
  },
]
const quotas = runtimes.map((r, i) => ({
  runtimeId: r.id,
  provider: r.provider,
  fetchedAt: iso(),
  available: true,
  plan: 'Pro',
  windows: [
    { id: 'five-hour', label: '5-hour', usedPercent: 26 + 20 * i, resetsAt: iso(-90) },
    { id: 'weekly', label: 'Weekly', usedPercent: 62, resetsAt: iso(-3000) },
  ],
}))
const metadata: TeamSkillMetadata = {
  createdAt: iso(40000),
  createdByUserId: USER.id,
  createdSource: 'desktop',
  updatedAt: iso(90),
  updatedByUserId: USER.id,
  updatedSource: 'agent',
  revision: 3,
  status: 'active',
  deletedAt: null,
  deletedByUserId: null,
  legacy: false,
}
let skills: TeamSkillSummary[] = [
  {
    name: 'release-checklist',
    displayName: 'Release checklist',
    description: 'Validate changes and prepare a release readiness summary.',
    fileCount: 3,
    hasSkillMd: true,
    totalBytes: 18432,
    lastModified: iso(90),
    metadata,
  },
  {
    name: 'design-review',
    displayName: 'Design review',
    description: 'Review typography, spacing, contrast, and responsive layouts.',
    fileCount: 2,
    hasSkillMd: true,
    totalBytes: 6144,
    lastModified: iso(180),
    metadata,
  },
  {
    name: 'legacy-notes',
    displayName: 'Legacy notes',
    description: 'A collection of notes pending migration.',
    fileCount: 1,
    hasSkillMd: false,
    totalBytes: 1024,
    lastModified: iso(240),
    metadata: { ...metadata, legacy: true },
  },
]
let files = skills.flatMap((skill) =>
  (skill.hasSkillMd
    ? ['SKILL.md', 'references/checklist.md', 'templates/report.md'].slice(0, skill.fileCount)
    : ['notes.md']
  ).map((name) => ({
    key: `skills/${skill.name}/${name}`,
    size: 2048,
    etag: 'demo-rev-3',
    lastModified: iso(90),
  })),
)
let memories: AgentMemoryItem[] = [
  {
    id: 'memory-1',
    type: 'fact',
    title: 'Release reporting preference',
    text: 'Always write a concise release summary with a short list of open issues and a clear go/no-go recommendation.',
    categories: ['preferences', 'release'],
    createdAt: iso(10000),
    updatedAt: iso(50),
    convId: TASK,
    userId: USER.id,
    appId: null,
    groupIds: [],
  },
  {
    id: 'memory-2',
    type: 'episode',
    title: 'Navigation review',
    text: 'The last review found focus order and keyboard navigation issues in the mobile menu.',
    categories: ['design', 'accessibility'],
    createdAt: iso(8000),
    updatedAt: iso(120),
    convId: BOT_TASK,
    userId: USER.id,
    appId: null,
    groupIds: [],
  },
  {
    id: 'memory-3',
    type: 'artifact',
    title: 'Responsive review strategy',
    text: 'Inspect the desktop and narrow layout before closing a design task.',
    categories: ['workflow', 'design'],
    createdAt: iso(9000),
    updatedAt: iso(30),
    convId: TASK,
    userId: null,
    appId: null,
    groupIds: [],
    gene: {
      title: 'Responsive review',
      triggerSignals: ['Layout changed', 'New navigation'],
      investigationPath: [
        {
          action: 'Check narrow layout',
          check: 'No clipping or overflow',
          nextWhen: 'Layout fits',
        },
        { action: 'Navigate by keyboard', check: 'Focus remains visible' },
      ],
      traps: ['Checking only the default viewport'],
      doNotUseWhen: ['Backend-only changes'],
      status: 'active',
      revision: 2,
      capsules: [
        {
          outcome: 'success',
          problem: 'Navigation overflow',
          actions: ['Resize the viewport'],
          verification: ['All links visible'],
          conversationId: TASK,
          observedAt: iso(60),
        },
      ],
    },
  },
  {
    id: 'memory-4',
    type: 'fact',
    title: 'Old checklist',
    text: 'Use the legacy deployment checklist.',
    categories: ['release'],
    createdAt: iso(12000),
    updatedAt: iso(900),
    convId: TASK,
    userId: USER.id,
    appId: null,
    groupIds: [],
    disabledAt: iso(50),
    disabledBy: USER.id,
    disabledReason: 'Replaced by the new checklist.',
  },
]
const event = (
  seq: number,
  type: string,
  payload: Record<string, unknown>,
  contentHot?: unknown,
): AgentJournalEvent => ({
  v: 1,
  eventId: `gallery|event|${seq === 1 ? 'm1' : 'm2'}|${seq}`,
  seq,
  ts: iso(30 - seq),
  type,
  actor: { userId: USER.id, teamId: TEAM },
  session: {
    conversationId: TASK,
    requestId: null,
    streamId: null,
    toolCallId: type.startsWith('tool_call') ? 'demo-tool' : null,
    modelId: 'codex',
  },
  payload,
  contentHot,
  payloadHash: 'demo-payload',
  prevHash: 'demo-prev',
  entryHash: 'demo-entry',
  contentVerified: true,
})
const events = [
  event(1, 'user_message', { messageId: 'm1' }, [{ type: 'text', text: 'Review the release.' }]),
  event(2, 'assistant_message', { messageId: 'm2' }, [
    { type: 'text', text: 'The review is ready.' },
  ]),
  event(3, 'tool_call_intent', { toolName: 'file_read', input: { path: 'README.md' } }),
  event(4, 'tool_call_result', {
    toolName: 'file_read',
    durationMs: 86,
    success: true,
    outputPreview: 'Release checklist loaded.',
  }),
]
const auditUsers = { [USER.id]: { name: USER.name, username: USER.username, avatarURL: '' } }
const auditRows = [task, bot, conversations[3]!].map((row) => ({
  sessionId: row.sessionId,
  title: row.title,
  ownerUserId: USER.id,
  firstTs: iso(90),
  lastTs: iso(1),
  eventCount: 12,
  mutationCount: 2,
  userIds: [USER.id],
  integrityLevel: 'sealed',
}))
const triggers = new Map<string, AgentTrigger[]>()
const goals = new Map<
  string,
  {
    id: string
    title: string
    objective: string
    progress: string
    state: string
    workState: string
    nextRunAt: string
    revision: number
    coordinatorId?: string
  }[]
>()

function routines(id: string) {
  if (!triggers.has(id))
    triggers.set(id, [
      {
        id: `${id}-routine-1`,
        userId: USER.id,
        targetSessionId: id,
        name: 'Morning status check',
        triggerType: 'heartbeat',
        heartbeatIntervalSeconds: 3600,
        messageTemplate: 'Check release progress.',
        enabled: true,
        canManage: true,
        nextRunAt: iso(-30),
        createdAt: iso(200),
        updatedAt: iso(),
        ...(id === GROUP ? { groupRoutineExecutor: BOT } : {}),
      },
      {
        id: `${id}-routine-2`,
        userId: USER.id,
        targetSessionId: id,
        name: 'Review until complete',
        triggerType: 'loop',
        loopSchedule: { intervalSeconds: 300, maxRuns: 12 },
        loopProgress: { runs: 4 },
        messageTemplate: 'Verify open items.',
        enabled: false,
        canManage: true,
        createdAt: iso(200),
        updatedAt: iso(),
        ...(id === GROUP ? { groupRoutineExecutor: 'auto' } : {}),
      },
    ])

  return triggers.get(id)!
}
function sessionGoals(id: string) {
  if (!goals.has(id))
    goals.set(id, [
      {
        id: `${id}-goal-1`,
        title: 'Ship a polished release',
        objective: 'Resolve all open review items.',
        progress: '3 of 5 checks complete. Mobile review is pending.',
        state: 'active',
        workState: 'ready',
        nextRunAt: iso(-30),
        revision: 1,
        ...(id === GROUP ? { coordinatorId: BOT } : {}),
      },
      {
        id: `${id}-goal-2`,
        title: 'Publish release notes',
        objective: 'Prepare notes for the team.',
        progress: 'Draft approved.',
        state: 'completed',
        workState: 'ready',
        nextRunAt: iso(),
        revision: 2,
      },
    ])

  return goals.get(id)!
}
let bypass = false
const savedFiles = new Map<string, string>()
const RUNTIME_FILES: Record<string, string> = {
  'README.md': '# Studio North website\n\nThe marketing site. Run `pnpm dev` to start it.\n',
  'release-report.md':
    '# Release 4.2 readiness\n\n- Responsive navigation verified\n- Design tokens updated\n- Accessibility review in progress\n\n**Mobile review is pending.**\n',
  'readiness.csv':
    'check,status\nnavigation,done\ntokens,done\naccessibility,running\nmobile,pending\n',
  'index.ts': "export { Nav } from './nav'\nexport * as tokens from './tokens.json'\n",
  'nav.tsx': 'export function Nav() {\n  return <nav aria-label="Main">Studio North</nav>\n}\n',
  'tokens.json': '{\n  "radius": 12,\n  "space": [4, 8, 12, 16]\n}\n',
  'Header.tsx': 'export function Header() {\n  return <header>Release 4.2</header>\n}\n',
}

/** A sample workspace file by name, as the runtime reads it: base64 data. */
function runtimeFile(path: string) {
  const name = path.split('/').at(-1) ?? ''
  const text = RUNTIME_FILES[name] ?? ''

  return { name, data: btoa(text), size: text.length }
}
const fallbacks: Record<string, string | null> = {}
const terminalListeners = new Set<(event: { id: string; type: 'data'; data: string }) => void>()

export function installFixtures() {
  const originalFetch = window.fetch.bind(window)

  // ProjectTerminalDialog talks directly to this object rather than window.api.
  Object.assign(workspaceRuntimeStreams, {
    onLocalTerminalEvent: (
      listener: (event: { id: string; type: 'data'; data: string }) => void,
    ) => {
      terminalListeners.add(listener)

      return () => terminalListeners.delete(listener)
    },
    localTerminalStart: async (id: string) => {
      setTimeout(
        () =>
          terminalListeners.forEach((listener) =>
            listener({
              id,
              type: 'data',
              data: 'Studio Box — gallery terminal\r\nNo commands are executed.\r\n$ ',
            }),
          ),
        100,
      )

      return { id, shell: 'Gallery' }
    },
    localTerminalInput: async (id: string, data: string) => {
      terminalListeners.forEach((listener) =>
        listener({ id, type: 'data', data: data === '\r' ? '\r\n$ ' : data }),
      )
    },
    localTerminalResize: async () => {},
    localTerminalClose: async () => {},
  })
  const unsupported = (name: string) =>
    Promise.reject(new Error(`Gallery fixture not configured: ${name}`))
  const ok = async () => ({ ok: true })
  // The real app API delegates to this interface, and direct request() calls below
  // are handled by the same isolated gallery. Unsupported operations never escape.
  const methods: Record<string, (...args: any[]) => any> = {
    agentListConversations: async (_team, options) => ({
      conversations: conversations.filter((row) =>
        options?.pendingDecision
          ? row.inputRequests?.length
          : options?.kind === 'channel'
            ? row.kind === 'channel'
            : row.kind !== 'channel',
      ),
      nextCursor: null,
      hasMore: false,
    }),
    agentGetConversation: async (id) => detail(id),
    agentListChannelAgents: async (id) => ({
      agents: id === DM ? AGENTS.slice(0, 1) : groupAgents,
    }),
    agentAddChannelAgent: async (_id, _team, agentId) => {
      groupAgents = AGENTS.filter(
        (agent) => agent.sessionId === agentId || groupAgents.includes(agent),
      )

      return { agents: groupAgents }
    },
    agentRemoveChannelAgent: async (_id, _team, agentId) => {
      groupAgents = groupAgents.filter((agent) => agent.sessionId !== agentId)
    },
    agentGetConversationParticipants: async (id) => accessOf(id),
    agentInviteConversationParticipants: async (id, _team, userIds) =>
      setAccess(id, {
        participants: [
          ...accessOf(id).participants,
          ...teammates
            .filter((person) => userIds.includes(person.id))
            .map(({ id, name, email }) => ({
              id,
              name,
              email,
              isOwner: false,
              role: 'reply' as const,
            })),
        ],
      }),
    agentRemoveConversationParticipant: async (id, _team, userId) =>
      setAccess(id, { participants: accessOf(id).participants.filter((p) => p.id !== userId) }),
    agentSetConversationGeneralAccess: async (id, _team, generalAccess) =>
      setAccess(id, { generalAccess }),
    agentGetCredentialOptions: async () => credentialOptions,
    agentGetConversationCredentials: async (id) => ({
      credentialAccess: detail(id).credentialAccess,
      options: credentialOptions,
    }),
    agentUpdateConversationCredentials: async ({ sessionId, credentialAccess }) => {
      conversations = conversations.map((r) =>
        r.sessionId === sessionId ? { ...r, credentialAccess } : r,
      )

      return { credentialAccess, options: credentialOptions }
    },
    agentGetAutoModeBypass: async () => ({ bypass }),
    agentSetAutoModeBypass: async (_id, value) => {
      bypass = value

      return { bypass }
    },
    agentMarkConversationRead: ok,
    agentRenameConversation: async (id, title) => {
      conversations = conversations.map((r) => (r.sessionId === id ? { ...r, title } : r))

      return detail(id)
    },
    agentSetConversationAvatar: async (id, avatar, _team, background) => {
      conversations = conversations.map((r) =>
        r.sessionId === id
          ? { ...r, avatar, avatarBackground: background ?? r.avatarBackground }
          : r,
      )

      return { avatar }
    },
    agentSetChiefOfStaff: async (id) => {
      conversations = conversations.map((r) => ({ ...r, isChiefOfStaff: r.sessionId === id }))

      return ok()
    },
    agentSetConversationArchived: async (id, archived) => {
      conversations = conversations.map((r) =>
        r.sessionId === id ? { ...r, archivedAt: archived ? iso() : undefined } : r,
      )

      return { ok: true, archived, sessionIds: [id] }
    },
    agentListTriggers: async (_team, id) => routines(id),
    agentUpdateTrigger: async (id, patch) => {
      for (const rows of triggers.values()) {
        const row = rows.find((r) => r.id === id)

        if (row) return Object.assign(row, patch)
      }

      return unsupported(id)
    },
    agentGetSessionConfig: async () => ({ status: 'ready', options: [] }),
    agentGetRuntimeState: async (id) => detail(id).runtimeState ?? { state: 'idle' },
    agentGetSessionRuntime: async () => ({ runtimeId: 'rt-codex', provider: 'codex' }),
    agentDismissDecision: async (id, requestId) => {
      conversations = conversations.map((r) =>
        r.sessionId === id
          ? { ...r, inputRequests: r.inputRequests?.filter((q) => q.id !== requestId) }
          : r,
      )

      return ok()
    },
    agentSnoozeDecision: async (id, requestId, _team, until) => {
      conversations = conversations.map((r) =>
        r.sessionId === id
          ? {
              ...r,
              inputRequests: r.inputRequests?.map((q) =>
                q.id === requestId ? { ...q, snoozedUntil: until } : q,
              ),
            }
          : r,
      )

      return ok()
    },
    agentAnswerDecision: async (id, requestId) => {
      conversations = conversations.map((r) =>
        r.sessionId === id
          ? { ...r, inputRequests: r.inputRequests?.filter((q) => q.id !== requestId) }
          : r,
      )

      return ok()
    },
    agentPostChannelMessage: async (_channel, _team, text, id) => {
      posts.push(message(id, 'user', text))

      return ok()
    },
    agentGetConversationMessages: async () => ({ messages: [], hasMore: false, nextCursor: null }),
    fileTransferListDownloads: async () => ({
      groups: [
        {
          groupId: 'demo-downloads',
          direction: 'download',
          status: 'ready',
          label: 'Release report',
          createdAt: iso(5),
          expiresAt: iso(-1440),
          files: ['release-report.md', 'readiness.csv', 'preview.png'].map((fileName, i) => ({
            id: `file-${i}`,
            fileName,
            relPath: fileName,
            size: 4096,
            contentType: i === 2 ? 'image/png' : 'text/plain',
            status: 'ready',
          })),
        },
      ],
    }),
    fileTransferDownloadOne: async ({ fileName }) => {
      const url = URL.createObjectURL(new Blob(['Gallery sample output'], { type: 'text/plain' }))
      const a = document.createElement('a')

      a.href = url
      a.download = fileName
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)

      return { saved: true }
    },
    atlasListTeamMembers: async () => [member, ...teammates],
    atlasListTeams: async () => [TEAM_INFO],
    atlasListRuntimeInstances: async () => runtimes,
    atlasListRuntimeQuotas: async () => quotas,
    atlasGetRuntimeInstanceStatus: async () => ({
      configured: true,
      selected: true,
      online: true,
      authenticated: true,
      connected: true,
      runtimeVersion: '0.130.8',
      latencyMs: 24,
      uptimeSeconds: 18000,
      attachedConversations: 9,
      busyConversations: 2,
      runtimeUpdate: {
        state: 'available',
        currentVersion: '0.130.8',
        latestVersion: '0.131.0',
        releaseUrl: '',
      },
    }),
    atlasGetRuntimeInstanceMetrics: async () => ({
      samples: Array.from({ length: 24 }, (_, i) => ({
        at: iso(24 - i),
        cpuMillicores: 180 + ((i * 23) % 250),
        memoryBytes: 1.4e9 + i * 1e7,
        sessions: 6 + (i % 3),
        diskTotalBytes: 50e9,
        diskUsedBytes: 14e9,
      })),
    }),
    atlasGetRuntimeQuotaHistory: async () =>
      quotas.flatMap((q) =>
        q.windows.map((w) => ({
          runtimeId: q.runtimeId,
          windowId: w.id,
          label: w.label,
          points: Array.from({ length: 14 }, (_, i) => ({
            at: iso((14 - i) * 60),
            usedPercent: (i * 7) % 90,
          })),
        })),
      ),
    atlasGetRuntimeFallback: async () => ({ fallbacks }),
    atlasUpdateRuntimeInstance: async (_team, id, patch) => {
      Object.assign(
        runtimes.find((r) => r.id === id)!,
        patch,
      )

      return ok()
    },
    atlasPutRuntimeFallback: async (_team, id, fallback) => {
      fallbacks[id] = fallback

      return { fallbacks }
    },
    atlasRequestRuntimeUpdate: async () => ({ version: '0.131.0' }),
    boxListDevices: async () => ({ devices: [], enabled: false }),
    atlasQueryTeamUsage: async (_team, query) => ({
      rows: [
        {
          keys: {
            [query.groupBy ?? 'model']: 'gpt-5',
            ...(query.bucket ? { time: iso(1440) } : {}),
          },
          inputTokens: 240000,
          cachedInputTokens: 64000,
          cacheWriteTokens: 0,
          outputTokens: 50000,
          reasoningTokens: 10000,
          totalTokens: 290000,
          costUsd: 1.24,
        },
      ],
      names: {},
    }),
    teamSkillsGetManifest: async (_team, scope = 'team') => ({
      scope,
      skills,
      orphans: [],
      truncated: false,
      limit: 100,
    }),
    teamSkillsListObjects: async (_team, scope = 'team') => ({
      scope,
      objects: files,
      truncated: false,
    }),
    teamSkillsGetHistory: async (_team, name, scope = 'team') => ({
      scope,
      name,
      metadata,
      origin: {
        repo: 'gallery-example/skills',
        ref: 'main',
        path: name,
        commitSha: '5e9a3c7',
        installedAt: iso(40000),
      },
      events: [
        {
          id: 'change-1',
          mutationId: 'change-1',
          phase: 'result',
          scope,
          teamId: TEAM,
          skillName: name,
          action: 'update',
          status: 'applied',
          actorUserId: USER.id,
          source: 'agent',
          requestId: null,
          conversationId: TASK,
          toolCallId: null,
          changedKeys: [`skills/${name}/SKILL.md`],
          revision: 3,
          beforeEtags: {},
          afterEtags: {},
          error: null,
          createdAt: iso(90),
        },
      ],
    }),
    teamSkillsGetObject: async (_team, key, scope = 'team') => ({
      scope,
      key,
      size: 2048,
      etag: 'demo-rev-3',
      contentType: 'text/markdown',
      lastModified: iso(90),
      presignedUrl: '',
      text: '---\nname: release-checklist\ndescription: Review a release\n---\n\n# Release review\n\n1. Review changes.\n2. Verify tests.\n3. Prepare a concise report.',
      textTruncated: false,
    }),
    teamSkillsDeleteObject: async (_team, key) => {
      files = files.filter((f) => f.key !== key)

      return ok()
    },
    teamSkillsDeleteSkill: async (_team, name) => {
      skills = skills.filter((s) => s.name !== name)
      files = files.filter((f) => !f.key.startsWith(`skills/${name}/`))

      return ok()
    },
    teamSkillsPutObject: async (_team, key) => {
      files.push({ key, size: 1024, etag: 'demo-upload', lastModified: iso() })

      return ok()
    },
    agentListMemories: async (_cursor, _limit, _team, scope, state) => ({
      enabled: true,
      memories: memories.filter(
        (m) =>
          (state === 'removed' ? Boolean(m.disabledAt) : !m.disabledAt) &&
          (scope === 'team' ? !m.userId : Boolean(m.userId)),
      ),
      nextCursor: null,
      hasMore: false,
    }),
    agentGetMemory: async (id) => memories.find((m) => m.id === id),
    agentGetMemoryScorecard: async () => ({
      scores: Object.fromEntries(
        memories.map((m) => [
          m.id,
          {
            turns: 32,
            applied: 19,
            corrections: 1,
            reachConversations: 7,
            reachUsers: 3,
            lastAppliedAt: iso(5),
            proven: true,
            applyRate: 0.59,
          },
        ]),
      ),
    }),
    agentDeleteMemory: async (id, _team, _scope, reason) => {
      memories = memories.map((m) =>
        m.id === id ? { ...m, disabledAt: iso(), disabledBy: USER.id, disabledReason: reason } : m,
      )

      return ok()
    },
    agentRestoreMemory: async (id) => {
      memories = memories.map((m) =>
        m.id === id ? { ...m, disabledAt: undefined, disabledReason: undefined } : m,
      )

      return ok()
    },
    agentListJournalConversations: async () => ({
      conversations: auditRows,
      users: auditUsers,
      nextCursor: null,
    }),
    agentListJournalEvents: async () => ({
      events,
      users: auditUsers,
      conversations: { [TASK]: { title: task.title } },
      nextCursor: null,
    }),
    agentGetJournal: async (id) => ({
      sessionId: id,
      events,
      integrity: {
        chainOk: true,
        violationCount: 0,
        violations: [],
        eventCount: events.length,
        verifiedThroughSeq: events.length,
        sealedThrough: events.length,
        truncated: false,
        headHash: 'demo-verified-hash',
        contentDivergenceCount: 0,
        level: 'sealed',
        lastAnchorAt: null,
      },
    }),
    agentExportJournal: async () => ({ saved: false }),
    takeWindowPage: async () => null,
    openSessionDesktop: async () => ({ display: 1 }),
    atlasListRuntimeFiles: async (_t, _r, _s, path) => ({
      entries: path.endsWith('/src')
        ? [
            { name: 'components', kind: 'directory' },
            { name: 'index.ts', kind: 'file' },
            { name: 'nav.tsx', kind: 'file' },
            { name: 'tokens.json', kind: 'file' },
          ]
        : path.endsWith('/components')
          ? [{ name: 'Header.tsx', kind: 'file' }]
          : [
              { name: 'src', kind: 'directory' },
              { name: 'README.md', kind: 'file' },
              { name: 'release-report.md', kind: 'file' },
              { name: 'readiness.csv', kind: 'file' },
            ],
      truncated: false,
    }),
    atlasReadRuntimeFile: async (_t, _r, _s, path) => runtimeFile(path),
    atlasTransferRuntimeFile: async (_t, _r, _s, path) => {
      const { name, size } = runtimeFile(path)

      return { groupId: 'demo-files', fileId: path, fileName: name, size, url: '' }
    },
    atlasReadLinkedFile: async (_t, _r, _s, path) => ({ ...runtimeFile(path), origin: 'runtime' }),
    agentFollowChanges: () => undefined,
    setSessionShortcutsActive: () => {},
    setComposerShortcutsActive: () => {},
    reportWindowSurface: () => {},
    suspendAppShortcuts: () => {},
    notifyZoom: () => {},
    appGetVersion: async () => 'Gallery',
    appOpenExternal: ok,
    appSetNativeTheme: ok,
    appSetLocale: ok,
    getZoomFactor: () => 1,
    onAgentChanges: () => () => {},
    onAppShortcut: () => () => {},
  }
  const original = window.api

  window.api = new Proxy(original, {
    get(target, key, receiver) {
      if (typeof key !== 'string') return Reflect.get(target, key, receiver)
      if (Object.hasOwn(methods, key)) return methods[key]
      if (key.startsWith('on')) return () => () => {}

      // Keep all unknown actions local (including native operations).
      return (..._args: unknown[]) => unsupported(key)
    },
  })
  window.fetch = async (input, init) => {
    const raw = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    const url = new URL(raw, location.href)

    if (url.origin === location.origin && !url.pathname.startsWith('/_workspace'))
      return originalFetch(input, init)
    const path = url.pathname.replace(/^\/_workspace/, '')
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    const json = (data: unknown) => Response.json(data)
    const goal = /^\/agent\/conversations\/([^/]+)\/goals(?:\/([^/]+))?(?:\/coordinator)?$/.exec(path)

    if (goal) {
      const list = sessionGoals(goal[1]!)

      if (goal[2] && method === 'PATCH') {
        const row = list.find((g) => g.id === goal[2])

        if (row)
          Object.assign(row, {
            ...body,
            ...(body.coordinator_id ? { coordinatorId: body.coordinator_id } : {}),
            revision: row.revision + 1,
          })

        return json(row ?? {})
      }

      return json({ goals: list, canManage: true })
    }
    if (path === '/agent/triggers' && method === 'POST') {
      const row = {
        ...body,
        id: crypto.randomUUID(),
        userId: USER.id,
        canManage: true,
        enabled: true,
        createdAt: iso(),
        updatedAt: iso(),
        nextRunAt: iso(-10),
      }

      routines(body.targetSessionId).push(row)

      return json(row)
    }
    if (path.endsWith('/test-fire')) return json({ ok: true })
    if (path.endsWith('/project-1/checkouts'))
      return json({
        canWorktree: true,
        refs: ['main', 'feature/release'],
        worktrees: [
          { path: '/workspaces/studio/website-review', branch: 'review', unavailable: false },
        ],
      })
    if (path === '/agent/projects/project-1')
      return json({
        id: 'project-1',
        name: 'Website',
        rootPath: workspace.path,
        computer: workspace.computer,
        settings: {
          actions: [
            { id: 'check', name: 'Build preview', command: 'pnpm build' },
            { id: 'check-tests', name: 'Run checks', command: 'pnpm test' },
          ],
        },
        repositoryRoot: workspace.path,
        revision: 1,
      })
    if (path.includes('/project-workspace/')) {
      const endpoint = path.split('/project-workspace/')[1]

      if (endpoint === 'fork') {
        const sessionId = body.forkSessionId

        conversations.push({
          ...base(sessionId, 'Fork of release review'),
          workspace,
          parentSessionId: TASK,
        })

        return json({ sessionId, workspace, context: 'portable' })
      }
      if (endpoint === 'repositories')
        return json({
          repositories: [
            {
              relativePath: '.',
              path: workspace.path,
              branch: 'feature/release',
              baseCommit: 'main',
            },
          ],
          shared: true,
        })
      if (endpoint === 'retention')
        return json({ managed: false, state: 'ready', repositories: [], canPreview: false })
      if (endpoint === 'operation' || endpoint === 'pending-operation') return json(null)
      if (endpoint === 'files')
        return json({
          entries: url.searchParams.get('path')
            ? [{ name: 'index.ts', kind: 'file' }]
            : [
                { name: 'src', kind: 'directory' },
                { name: 'README.md', kind: 'file' },
                { name: 'release-report.md', kind: 'file' },
              ],
          truncated: false,
        })
      if (endpoint === 'search')
        return json({ entries: [{ path: 'README.md', kind: 'file' }], truncated: false })
      if (endpoint === 'file') {
        if (method === 'POST') {
          savedFiles.set(body.path, body.text)

          return json({ revision: 'demo-2', size: body.text.length })
        }

        return json({
          size: 218,
          revision: 'demo-1',
          binary: false,
          editable: true,
          text:
            savedFiles.get(url.searchParams.get('path') ?? '') ??
            '# Studio release\n\nReady for review.\n',
        })
      }
      if (endpoint === 'git')
        return json(
          method === 'POST'
            ? { ok: true, operationId: 'demo-op' }
            : {
                available: true,
                branch: 'feature/release',
                refs: ['refs/heads/main', 'refs/heads/feature/release'],
                remotes: ['origin'],
                truncated: false,
                files: [{ path: 'src/index.ts', index: 'M', worktree: ' ' }],
                history: [
                  { commit: 'ab123456789', time: iso(30), title: 'Update responsive navigation' },
                ],
              },
        )
      if (endpoint === 'runs') return json([])
      if (endpoint === 'diff')
        return json({
          files: [{ path: 'src/index.ts', status: 'M', added: 12, removed: 3 }],
          patch: 'diff --git a/src/index.ts b/src/index.ts\n@@ -1 +1 @@\n-old\n+new',
          truncated: false,
        })
      if (endpoint === 'pulls')
        return json({
          head: 'feature/release',
          commit: 'ab123456789',
          dirty: true,
          truncated: false,
          remotes: [
            {
              name: 'origin',
              fetch: 'https://example.invalid/studio/website.git',
              push: 'https://example.invalid/studio/website.git',
            },
          ],
          installations: [{ id: 1, label: 'Studio GitHub' }],
          operations: [],
        })
      if (endpoint === 'action')
        return json({
          status: 'succeeded',
          exitCode: 0,
          output: 'Build completed successfully.',
          truncated: false,
        })
      if (endpoint === 'pulls/lookup')
        return json({
          target: {
            headRepo: 'studio/website',
            baseRepo: 'studio/website',
            head: 'feature/release',
            headCommit: 'ab123456789',
          },
          defaultBranch: 'main',
          remoteHead: 'ab123456789',
          pushed: true,
          baseWritable: true,
          dirty: false,
          truncated: false,
          pulls: [
            {
              number: 42,
              title: 'Improve responsive navigation',
              state: 'open',
              draft: true,
              base: 'main',
              headCommit: 'ab123456789',
              url: 'https://example.invalid/pull/42',
              createdAt: iso(30),
            },
          ],
        })
      if (endpoint?.includes('actions')) return json([])
    }

    return Response.json(
      { error: { code: 'gallery_only', message: 'This action is not connected in the gallery.' } },
      { status: 404 },
    )
  }
}
