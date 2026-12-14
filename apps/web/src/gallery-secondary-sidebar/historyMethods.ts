import type { AgentJournalEvent, AgentMemoryItem } from '../api'

import { iso, TASK, USER, BOT_TASK, TEAM } from './sampleTeam.ts'
import { task, bot, chatStore } from './sampleChats.ts'
import { ok } from './sampleApi.ts'
import type { FixtureMethods } from './sampleApi.ts'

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
const auditRows = [task, bot, chatStore.conversations[3]!].map((row) => ({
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

export const historyMethods: FixtureMethods = {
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
}
