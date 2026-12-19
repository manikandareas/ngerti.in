import { encodePixelAvatar } from '../../../packages/pixel-avatar/recipe'
import { changes } from './changes'
import { publishRuntimeStates } from '../../web/src/lib/agentRuntimeStates'
import { receiveConversationReadStates } from '../../web/src/lib/agentUnreadSessions'
import type { FileTransferGroup } from '../../web/src/types'
import type { Scene } from '../src/tour'
import { avatar, team } from '../src/team'
import {
  AGENTS,
  BOT,
  DM,
  TASK,
  TEAM,
  USER,
  installFixtures,
  iso,
} from '../../web/src/gallery-secondary-sidebar/fixtures'
import {
  base,
  chatStore,
  message,
  workspace,
} from '../../web/src/gallery-secondary-sidebar/sampleChats'
import { runtimeMethods } from '../../web/src/gallery-secondary-sidebar/runtimeMethods'
import { chatMethods } from '../../web/src/gallery-secondary-sidebar/chatMethods'
import { setSidebarMode } from '../../web/src/components/sidebar/sidebarModeStore'
import { channelRevision } from '../../web/src/components/channels/channelRevision'
import { queryKeys } from '../../web/src/lib/query/keys'
import { queryClient } from '../../web/src/lib/query/client'
import type {
  AgentConversation,
  AgentConversationDetail,
  AgentTimelineEvent,
  ChannelAgent,
} from '../../web/src/api'

export const [pip, milo, nori] = team.map(({ name, color }): ChannelAgent => ({
  sessionId: name === 'Milo' ? BOT : name.toLowerCase(),
  title: name,
  ownerId: USER.id,
  avatar: encodePixelAvatar(avatar(color)),
  provider: 'codex',
  presence: { state: 'online' },
}))
const bots = [milo, pip, nori]
const codeTask = { ...base(TASK, 'Fix mobile signup'), workspace }
const launch = {
  id: workspace.projectId,
  name: 'launch-web',
  rootPath: workspace.path,
  repositoryRoot: workspace.path,
  computer: workspace.computer,
  settings: {},
  revision: 1,
}
export const pipChat = 'dm-pip'
const flowTasks = [
  'Prepare launch brief',
  'Review pricing page copy',
  'Summarize beta interviews',
  'Check campaign links',
  'Plan next week’s newsletter',
]
const codeHistory = [
  'Track successful signups',
  'Add campaign link previews',
  'Fix dark mode on checkout',
  'Cache the pricing page',
]

export function post(minutes: number, text: string, bot?: ChannelAgent) {
  const row = message('post-' + minutes, bot ? 'assistant' : 'user', text, bot)
  return { ...row, createdAt: iso(minutes), metadata: { ...row.metadata, sentAt: iso(minutes) } }
}

const history = [
  post(75, 'Can you pull together the feedback from our beta group?'),
  post(
    71,
    'I reviewed 26 responses. People love the new templates, but three testers couldn’t join from their phones.',
    milo,
  ),
  post(38, 'Did they mention which phones?'),
  post(
    34,
    'Two iPhones and a Pixel. They all saw the cookie notice covering the signup button.',
    milo,
  ),
  post(
    23,
    'We launch tomorrow at 9. Clean up the waitlist, draft the invite and fix mobile signup. Hold the email until I approve.',
  ),
  post(
    22,
    'I’ll have Pip check the list in the browser and Nori write the invite. I’ll open a Code Task in **launch-web** for the signup fix.',
    milo,
  ),
]
const videoName = 'mobile-signup.mp4'
const recording: FileTransferGroup = {
  groupId: 'signup-recording',
  direction: 'download',
  status: 'ready',
  label: 'Mobile signup test',
  createdAt: iso(1),
  expiresAt: iso(-1440),
  files: [
    {
      id: 'signup-video',
      fileName: videoName,
      relPath: videoName,
      contentType: 'video/mp4',
      size: null,
      status: 'ready',
      downloadUrl: '/' + videoName,
    },
  ],
}
const report = post(
  1,
  '**Mobile signup passed all three checks.** Here’s the recording. The email is still on hold. Should I open a pull request?',
  milo,
)
const results = [
  post(
    3,
    'Pip removed 18 duplicates from the export. Nori’s draft for **1,240 people** is ready for review.\n\n> **You’re in! Welcome to Studio North**\n> Your workspace is ready. Pick a template to start your first project.',
    milo,
  ),
  {
    ...report,
    id: 'mobile-signup-result',
    parts: [...report.parts, { type: 'transfer-download', groupId: recording.groupId }],
  },
]
const browserHistory = [
  post(68, 'For tomorrow’s launch, count each person once. Keep the original list intact.'),
  post(65, 'I’ll use the unique email filter and export a separate CSV.', pip),
  post(
    17,
    'Milo asked me to verify the final list. I’m checking the dashboard in Agent Browser now.',
    pip,
  ),
  post(
    14,
    'I found **1,258 signups**. There are 18 repeat addresses, so I’ll exclude those from the export.',
    pip,
  ),
  post(
    12,
    '**1,240 unique contacts exported.** I sent the CSV to Nori. The original list is unchanged.',
    pip,
  ),
]

const handoffs = [
  pip,
  nori,
  { sessionId: TASK, title: codeTask.title, provider: 'codex' as const },
].map((to, index): AgentTimelineEvent => ({
  kind: 'delegated',
  at: iso(21 - index),
  text: to.title,
  delegation: { via: to.sessionId === TASK ? 'create_thread' : 'assign_bot_task', from: milo, to },
}))

function taskTranscript(scene: Scene) {
  function entry(minutes: number, text: string, role: 'user' | 'assistant' = 'assistant') {
    const row = message('task-' + minutes, role, text)
    return { ...row, createdAt: iso(minutes), metadata: { ...row.metadata, sentAt: iso(minutes) } }
  }
  const messages = [
    entry(
      18,
      'Fix the mobile signup button in launch-web. Keep the cookie notice visible and add a regression test.',
      'user',
    ),
    entry(
      14,
      'Reproduced at 375px. The cookie notice covers the Join button. I’m adding space below the form and increasing the tap target to 48px.',
    ),
  ]
  if (scene !== 'edit') {
    messages.push(
      entry(
        10,
        'The banner wraps on narrower screens. I’m measuring its height so the button stays in reach.',
      ),
    )
  }
  if (scene === 'test' || scene === 'done' || scene === 'results') {
    messages.push(
      entry(7, 'The layout fix is in place. Running the signup test at 320, 375 and 430px.'),
    )
  }
  if (scene === 'done' || scene === 'results') {
    const result = entry(
      4,
      '**3/3 tests passed.** The Join button works with the banner open at all three widths. Ready for review.',
    )
    return [
      ...messages,
      {
        ...result,
        parts: [
          {
            type: 'tool',
            toolName: 'Bash',
            toolCallId: 'signup-check',
            state: 'output-available',
            input: { command: 'bunx playwright test tests/signup.spec.ts' },
            output: '3 passed (4.1s)',
            startedAt: Date.now() - 4100,
            completedAt: Date.now(),
          },
          ...result.parts,
        ],
      },
    ]
  }
  return messages
}

const chats = new Map<string, AgentConversationDetail>()
let current: Scene = 'brief'
let revision = 0

export function showScene(scene: Scene) {
  current = scene
  const delegated = scene !== 'brief'
  const assigned = delegated && scene !== 'delegate'
  const done = scene === 'done' || scene === 'results'
  const browsing = scene === 'open' || scene === 'filter' || scene === 'export'
  const checking = scene === 'delegate' || scene === 'assign' || browsing
  const previews = [
    done ? 'Launch update ready' : 'Preparing tomorrow’s launch',
    scene === 'brief'
      ? 'I’ll keep the original list.'
      : checking
        ? 'Checking the waitlist'
        : '1,240 unique contacts exported',
    done ? 'Launch invitation ready' : 'Drafting the invite',
  ]
  const conversations: AgentConversation[] = []
  bots.forEach((agent, index) => {
    const { sessionId, title, avatar, provider } = agent
    const channel = index === 0 ? DM : 'dm-' + sessionId
    const working = agent === pip ? checking : agent === nori && delegated && !done
    const tools =
      agent === pip && browsing
        ? [{ id: 'waitlist', title: 'Agent Browser', status: 'running' }]
        : []
    const messages =
      agent === milo
        ? scene === 'results'
          ? [...history, ...results]
          : history
        : agent === pip
          ? browserHistory.slice(0, scene === 'open' ? 3 : scene === 'filter' ? 4 : 5)
          : []
    const chat: AgentConversationDetail = {
      ...base(channel, title),
      kind: 'channel',
      agentSessionIds: [sessionId],
      faces: [
        { id: sessionId, name: title, agent: { avatar, provider, isChiefOfStaff: index === 0 } },
      ],
      lastMessage: { text: previews[index] },
      lastActiveAt: iso(index + 1),
      firstMessage: previews[index],
      messages,
      messageCount: messages.length,
      messagesFirstIndex: 0,
      timelineEvents: agent === milo && delegated ? handoffs.slice(0, assigned ? 3 : 2) : [],
    }
    conversations.push(
      {
        ...base(sessionId, title),
        avatar,
        isChiefOfStaff: index === 0,
        activeRun: agent === pip && browsing ? { streamId: 'waitlist', startedAt: iso(17) } : null,
        runtimeState: {
          state: working ? 'active' : 'idle',
          channelIds: working ? [channel] : [],
          tools,
        },
      },
      chat,
    )
    chats.set(channel, chat)
    queryClient.setQueryData(queryKeys.channel(TEAM, channel), {
      detail: chat,
      agents: [agent],
      revision: channelRevision(chat),
    })
  })
  flowTasks.forEach((title, i) =>
    conversations.push({
      ...base('flow-' + i, title),
      lastActiveAt: iso(26 + i * 24),
      agentRuntime: i % 2 === 0 ? 'claude-code' : 'codex',
    }),
  )
  if (assigned) {
    const task: AgentConversation = {
      ...codeTask,
      runtimeState: { state: done ? 'idle' : 'active' },
      activitySeq: ++revision,
      readSeq: done ? revision - 1 : revision,
      messageCount: taskTranscript(scene).length,
    }
    receiveConversationReadStates([task])
    conversations.push(task)
  }
  codeHistory.forEach((title, i) =>
    conversations.push({
      ...base('code-' + i, title),
      workspace: { ...workspace, workspaceId: 'checkout-' + i },
      lastActiveAt: iso(34 + i * 47),
      agentRuntime: i % 2 === 0 ? 'claude-code' : 'codex',
    }),
  )
  chatStore.conversations = conversations
  publishRuntimeStates(
    conversations.flatMap((row) =>
      row.runtimeState ? [[row.sessionId, row.runtimeState] as const] : [],
    ),
  )
  queryClient.setQueryData(queryKeys.agentSessions(TEAM), conversations)
}

export function setup() {
  AGENTS.splice(0, AGENTS.length, ...bots)
  chatMethods.agentListChannelAgents = async (id: string) => ({
    agents: bots.filter((agent) => (agent === milo ? id === DM : id === 'dm-' + agent.sessionId)),
  })
  chatMethods.agentGetConversation = async (id: string) => {
    const chat = chats.get(id)
    if (chat) return chat
    const row = chatStore.conversations.find((item) => item.sessionId === id) ?? base(id, 'Launch')
    return {
      ...row,
      messagesFirstIndex: 0,
      timelineEvents: [],
      messages: id === TASK ? taskTranscript(current) : [],
    }
  }
  runtimeMethods.fileTransferListDownloads = async () => ({ groups: [] })
  runtimeMethods.fileTransferResolve = async () => recording
  runtimeMethods.fileTransferDownloadOne = async () => {
    const link = document.createElement('a')
    link.href = '/' + videoName
    link.download = videoName
    link.click()
    return { saved: true }
  }
  installFixtures()
  setSidebarMode(TEAM, 0)
  queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } })
  const fixtureFetch = window.fetch
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href)
    const path = url.pathname
    if (path.endsWith('/browser-tabs/pip/preview'))
      return Response.json({
        frame: { kind: 'browser', host: 'studio.example', tab: 1, tabs: [1] },
      })
    if (path.endsWith('/agent/proactive'))
      return Response.json({
        status: 'ready',
        chiefBotId: BOT,
        chiefName: milo.title,
        dmChannelId: DM,
        chiefRevision: 1,
        activeHours: { from: 8, until: 21 },
        timeZone: 'Asia/Jakarta',
        candidates: bots,
      })
    if (path.endsWith('/agent/projects')) return Response.json([launch])
    if (path.endsWith('/agent/projects/project-1')) return Response.json(launch)
    // Newest file first keeps the current patch visible even in the stacked phone layout.
    const files = changes
      .slice(0, current === 'edit' ? 1 : current === 'notice' ? 2 : changes.length)
      .reverse()
    if (path.endsWith('/project-workspace/git'))
      return Response.json({
        available: true,
        branch: 'fix/mobile-signup',
        refs: ['refs/heads/main'],
        remotes: ['origin'],
        truncated: false,
        history: [],
        files: files.map(({ path }) => ({ path, index: ' ', worktree: 'M' })),
      })
    if (path.endsWith('/project-workspace/diff')) {
      const file = files.find((row) => row.path === url.searchParams.get('path'))
      return Response.json(
        file
          ? { revision: 'demo', truncated: false, patch: file.patch }
          : {
              files: files.map(({ path, status, added, removed }) => ({
                path,
                status,
                added,
                removed,
              })),
              truncated: false,
            },
      )
    }
    return fixtureFetch(input, init)
  }
}
