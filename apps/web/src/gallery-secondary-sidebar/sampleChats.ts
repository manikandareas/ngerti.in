import { newPixelAvatarId } from '../lib/botAvatars'
import type {
  AgentConversation,
  AgentConversationDetail,
  AgentPersistedMessage,
  ChannelAgent,
} from '../api'

import {
  USER,
  iso,
  TEAM,
  credentialSelection,
  BOT,
  TASK,
  BOT_TASK,
  DM,
  GROUP,
} from './sampleTeam.ts'

export const workspace = {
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

export const base = (sessionId: string, title: string): AgentConversation => ({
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
export const bot = {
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

export const task = {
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
export const chatStore = {
  conversations: [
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
  ] as AgentConversation[],
}
export const message = (
  id: string,
  role: 'user' | 'assistant',
  text: string,
  agent?: ChannelAgent,
) => ({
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
export const posts: AgentPersistedMessage[] = [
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
export const detail = (id: string): AgentConversationDetail => ({
  ...(chatStore.conversations.find((row) => row.sessionId === id) ?? base(id, 'Sample task')),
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
