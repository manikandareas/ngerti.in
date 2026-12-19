// Gallery of chat components: the real ones rendered with sample data, and (later) redesigns.
/* eslint-disable react-refresh/only-export-components, max-lines, @typescript-eslint/no-non-null-assertion, sonarjs/no-duplicate-string, @typescript-eslint/no-empty-function -- standalone design gallery entry */
import { QueryClientProvider } from '@tanstack/react-query'
import clsx from 'clsx'
import { Component, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import '../workspace-client'
import '../index.css'
import { AgentAvatar } from '../components/agent/AgentAvatar'
import { MessageResponse } from '../components/agent/MessageResponse'
import { AgentEventMessage } from '../components/agent/panel/AgentEventMessage'
import { AnsweredNotice } from '../components/agent/panel/AnsweredNotice'
import { AssistantMessage } from '../components/agent/panel/AssistantMessage'
import { ChoiceCard } from '../components/agent/panel/ChoiceCard'
import { Composer } from '../components/agent/panel/Composer'
import { ConnectCardContext } from '../components/agent/panel/connectCardContext'
import {
  EMPTY_CREDENTIAL_ACCESS,
  EMPTY_CREDENTIAL_OPTIONS,
} from '../components/agent/panel/constants'
import { ConversationPlaceholder } from '../components/agent/panel/ConversationPlaceholder'
import { DictationBar } from '../components/agent/panel/DictationBar'
import { EditMessageForm } from '../components/agent/panel/EditMessageForm'
import { FailureRow } from '../components/agent/panel/FailureRow'
import { parseMessageMetadata } from '../components/agent/panel/messageMetadata'
import { ModelSelector } from '../components/agent/panel/ModelSelector'
import { ThinkingPartView } from '../components/agent/panel/partChrome'
import { QueuedStrip } from '../components/agent/panel/QueuedStrip'
import { ReplyQuote } from '../components/agent/panel/ReplyQuote'
import { SecretCard } from '../components/agent/panel/SecretCard'
import { StoppedTurnEnding } from '../components/agent/panel/StoppedTurnEnding'
import { TimelineEventLine } from '../components/agent/panel/TimelineEventLine'
import { ToolPartView } from '../components/agent/panel/ToolPartView'
import { TurnInterruptedPartView } from '../components/agent/panel/TurnInterruptedPartView'
import { UserMessage } from '../components/agent/panel/UserMessage'
import { PresenceTag } from '../components/agent/PresenceTag'
import { BotChatQuestion } from '../components/channels/BotChatQuestions'
import { BotIdentity } from '../components/channels/BotIdentity'
import { ChannelEmptyState } from '../components/channels/ChannelEmptyState'
import { ChannelMessages } from '../components/channels/ChannelMessages'
import { ChatIcon, ReplyingBanner } from '../components/channels/channelParts'
import { ChannelMessage } from '../components/channels/ChannelPost'
import { ChannelReplyFailed } from '../components/channels/ChannelReplyFailed'
import { Typing } from '../components/channels/ChannelTyping'
import { ReplyButton } from '../components/channels/ReplyButton'
import { ToastProvider } from '../components/ui/ToastProvider'
import { ThemeProvider } from '../hooks/ThemeProvider'
import { useTheme } from '../hooks/useTheme'
import { newPixelAvatarId } from '../lib/botAvatars'
import { queryClient } from '../lib/query/client'

import { InboxSimulation } from './InboxSimulation'
import { AskLine } from './redesign/AskLine'
import { BubbleEvent, BubbleRun, BubbleTyping, Face } from './redesign/BotBubble'
import { BotProfile, BubbleIntro, GroupIcon } from './redesign/BotChrome'
import { BotComposer } from './redesign/BotComposer'
import { BotDictation } from './redesign/BotDictation'
import { BubbleFailed, PixelPresence } from './redesign/BotStatus'
import { PixelAvatar } from './redesign/PixelAvatar'
import {
  TaskAnswered,
  TaskHalt,
  TaskStopped,
  TaskUnavailable,
  TaskWake,
} from './redesign/TaskStatus'
import {
  TaskAsk,
  TaskEdit,
  TaskExchange,
  TaskHero,
  TaskQueue,
  TaskReply,
} from './redesign/TaskTurn'
import { TaskSteps } from './redesign/TaskWork'

import type { AgentPersistedMessage, AgentTimelineEvent, ChannelAgent, ChannelFace } from '../api'
import type { SessionConfigSelection, SessionConfigState } from '../api/session-config-types'
import type { BubbleBot, BubblePost, BubbleReply } from './redesign/BotBubble'
import type { ConnectCardContextValue } from '../components/agent/panel/connectCardContext'
import type { Message } from '../components/agent/panel/model'
import type { ToolPart, TurnInterruptedPart } from '../components/agent/panel/parts'
import type { RuntimeInstance } from '../types/runtime'
import type { ReactNode } from 'react'

/* ---------- sample data ---------- */

const TEAM = 'gallery-team'
const VIEWER = 'viewer'
const CHANNEL = 'gallery-channel'
const NOW = Date.now()
const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString()
const noop = () => {}
const links = { channelId: CHANNEL, renderLink: (_: string, children: ReactNode) => children }

const BOT_FACE: ChannelFace = {
  id: 'bot-aria',
  name: 'Aria',
  agent: { avatar: 'aria', avatarBackground: 'peach', provider: 'claude-code' },
}
// The composer's real controls (agent, credentials, permission mode, model) with static data:
// the app wires them to the team's runtimes and session config, which the gallery has none of.
const DEMO_RUNTIMES: RuntimeInstance[] = [
  {
    id: 'rt-claude',
    provider: 'claude-code',
    label: 'Claude Code',
    status: 'active',
    kind: 'managed',
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'rt-codex',
    provider: 'codex',
    label: 'Codex',
    status: 'active',
    kind: 'managed',
    createdAt: '2026-01-01T00:00:00Z',
  },
]
const DEMO_MODEL_CONFIG: SessionConfigState = {
  status: 'ready',
  options: [
    {
      id: 'model',
      name: 'Model',
      kind: 'model',
      currentValue: 'opus',
      options: [
        { value: 'opus', name: 'Opus', description: 'Most capable' },
        { value: 'sonnet', name: 'Sonnet' },
        { value: 'haiku', name: 'Haiku', description: 'Fastest' },
      ],
    },
    {
      id: 'effort',
      name: 'Effort',
      kind: 'effort',
      currentValue: 'medium',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'medium', name: 'Medium' },
        { value: 'high', name: 'High' },
      ],
    },
  ],
}

function ComposerDemo({
  variant,
  newChat,
  readOnly,
  draftKey,
}: {
  variant?: 'hero'
  newChat?: boolean
  readOnly?: boolean
  draftKey: string
}) {
  const [runtimeId, setRuntimeId] = useState('rt-claude')
  const [credentials, setCredentials] = useState(EMPTY_CREDENTIAL_ACCESS)
  const [bypass, setBypass] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const [modelConfig, setModelConfig] = useState(DEMO_MODEL_CONFIG)
  const runtime = DEMO_RUNTIMES.find((r) => r.id === runtimeId)!
  const select = ({ configId, value }: SessionConfigSelection) =>
    setModelConfig((c) => ({
      ...c,
      options: c.options.map((o) => (o.id === configId ? { ...o, currentValue: value } : o)),
    }))

  return (
    <Composer
      variant={variant}
      newChat={newChat}
      readOnly={readOnly}
      onSend={() => true}
      onStop={noop}
      draftKey={draftKey}
      credentialSelector={readOnly ? undefined : {
        options: EMPTY_CREDENTIAL_OPTIONS,
        value: credentials,
        saving: false,
        onOpen: noop,
        onChange: setCredentials,
      }}
      bypassControl={{ active: bypass, onSelect: setBypass }}
      runtimeControl={readOnly ? undefined : {
        value: {
          id: runtime.id,
          provider: runtime.provider,
          label: runtime.label,
          status: runtime.status,
        },
        options: DEMO_RUNTIMES,
        onSelect: setRuntimeId,
      }}
      newConversationModelControl={
        <ModelSelector
          control={{
            data: modelConfig,
            loading: false,
            slow: false,
            saving: false,
            error: undefined,
            writeError: undefined,
            queued: undefined,
            open: modelOpen,
            setOpen: setModelOpen,
            select,
            refresh: noop,
          }}
          disabled={Boolean(readOnly)}
          hero={variant === 'hero'}
        />
      }
    />
  )
}

const PERSON_FACE: ChannelFace = { id: 'u-mei', name: 'Mei Chen' }
const CITRA_FACE: ChannelFace = {
  id: 'bot-citra',
  name: 'Citra',
  agent: { avatar: 'citra', avatarBackground: 'mint', provider: 'claude-code' },
}
const AGENTS: ChannelAgent[] = [
  {
    sessionId: 'bot-aria',
    title: 'Aria',
    ownerId: VIEWER,
    avatar: 'aria',
    avatarBackground: 'peach',
    provider: 'claude-code',
  },
]

const bash = (overrides: Partial<ToolPart> = {}): ToolPart => ({
  type: 'tool',
  toolCallId: 'bash',
  toolName: 'Bash',
  state: 'output-available',
  input: { command: 'pnpm test --filter web' },
  output: '✓ 412 tests passed (8.2s)',
  startedAt: NOW - 9_000,
  completedAt: NOW - 800,
  ...overrides,
})

const userMessage: Message = {
  id: 'u1',
  role: 'user',
  createdAt: NOW - 60_000,
  parts: [{ type: 'text', text: 'Fix the scheduler Redis port and run the tests, please.' }],
}
const userWithFiles: Message = {
  id: 'u2',
  role: 'user',
  createdAt: NOW - 50_000,
  parts: [
    { type: 'text', text: 'Here are the logs from last night.' },
    {
      type: 'transfer-upload',
      groupId: 'g1',
      status: 'ready',
      files: [
        { fileName: 'scheduler.log', size: 48_213, status: 'ready' },
        { fileName: 'redis.conf', size: 1_204, status: 'ready' },
      ],
    },
  ],
}
const assistantText: Message = {
  id: 'a1',
  role: 'assistant',
  createdAt: NOW - 30_000,
  parts: [
    {
      type: 'text',
      text: 'Done. The scheduler read `REDIS_PORT` as a string, so the client fell back to **6379**.\n\n- Parsed the port as a number in `config.ts`\n- Added a test for the fallback\n\n```ts\nconst port = Number(process.env.REDIS_PORT ?? 6379)\n```',
    },
  ],
}
const assistantWork: Message = {
  id: 'a2',
  role: 'assistant',
  createdAt: NOW - 20_000,
  parts: [
    { type: 'reasoning', text: 'The port is read before dotenv loads; check config order.' },
    {
      type: 'tool',
      toolCallId: 'read-1',
      toolName: 'Read',
      state: 'output-available',
      input: { path: 'apps/scheduler/src/config.ts' },
      output: 'export const port = process.env.REDIS_PORT',
    },
    bash({ toolCallId: 'bash-1' }),
    { type: 'text', text: 'All 412 tests pass after the fix.' },
  ],
}
const assistantStreaming: Message = {
  id: 'a3',
  role: 'assistant',
  parts: [
    bash({
      toolCallId: 'bash-live',
      state: 'input-available',
      completedAt: undefined,
      output: undefined,
      liveOutput: { stdout: 'RUN  v3.2.0\n ✓ config.test.ts (4)\n', stderr: '' },
    }),
  ],
}
const assistantThread: Message = {
  id: 'a4',
  role: 'assistant',
  createdAt: NOW - 10_000,
  parts: [
    { type: 'text', text: 'I started a Task for the cost audit.' },
    {
      type: 'tool',
      toolCallId: 'thread-1',
      toolName: 'create_thread',
      state: 'output-available',
      input: { title: 'Audit k8s cost report', model: 'opus', effort: 'high' },
      output: { threadId: '3c2e03db-1111-4222-8333-444455556666', agentRuntime: 'codex' },
    },
  ],
}
const assistantError: Message = {
  id: 'a5',
  role: 'assistant',
  createdAt: NOW - 5_000,
  parts: [
    bash({
      toolCallId: 'bash-err',
      state: 'output-error',
      input: { command: 'kubectl apply -f deploy.yaml' },
      output: undefined,
      errorText: 'error: the server has asked for the client to provide credentials',
    }),
    { type: 'text', text: 'The cluster rejected the credentials. Can you sign in again?' },
  ],
}
const assistantDecision: Message = {
  id: 'a6',
  role: 'assistant',
  createdAt: NOW - 3_000,
  parts: [
    {
      type: 'tool',
      toolCallId: 'decide-1',
      toolName: 'request_user_decision',
      state: 'input-available',
      input: {
        category: 'approval',
        question: 'Merge the release branch?',
        body: 'CI is green and the changelog is ready.',
        options: ['Merge', 'Wait'],
      },
    },
  ],
}

const interrupted = (
  reason: TurnInterruptedPart['reason'],
  message: string,
  cause?: TurnInterruptedPart['cause'],
): TurnInterruptedPart => ({
  type: 'turn-interrupted',
  id: `ti-${reason}-${cause ?? ''}`,
  reason,
  message,
  createdAt: iso(1),
  ...(cause ? { cause } : {}),
})

const cardCtx: ConnectCardContextValue = {
  send: () => true,
  answer: () => true,
  dismiss: () => Promise.resolve(false),
  snooze: noop,
  saveSecret: () => Promise.resolve('/secrets/TOKEN'),
}

const botPost = (id: string, text: string, minutesAgo: number): AgentPersistedMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  createdAt: iso(minutesAgo),
  metadata: {
    version: 1,
    sender: { type: 'agent', id: 'bot-aria', displayName: 'Aria', agentRuntime: 'claude-code' },
    source: 'agent.thread',
    sourceSessionId: 'bot-aria',
    sentAt: iso(minutesAgo),
  },
})
const personPost = (
  id: string,
  text: string,
  minutesAgo: number,
  senderId = VIEWER,
  extra: Partial<NonNullable<AgentPersistedMessage['metadata']>> = {},
): AgentPersistedMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  createdAt: iso(minutesAgo),
  metadata: {
    version: 1,
    sender: { type: 'user', id: senderId, displayName: senderId === VIEWER ? 'You' : 'Mei Chen' },
    source: 'ngertiin',
    sentAt: iso(minutesAgo),
    ...extra,
  },
})

const CHANNEL_MESSAGES: AgentPersistedMessage[] = [
  personPost('p1', 'Aria, can you post the standup minutes?', 12),
  botPost('p2', 'Minutes are posted. Three blockers, all on the release branch.', 11),
  personPost('p3', 'Thanks! Which one is first?', 4, 'u-mei'),
  botPost('p4', 'The scheduler Redis port. I opened a Task for it.', 3),
]
const CHANNEL_EVENTS: AgentTimelineEvent[] = [
  {
    kind: 'participant_invited',
    at: iso(13),
    text: 'You added Mei Chen',
    actor: { id: VIEWER, name: 'You', avatarURL: '' },
    target: { id: 'u-mei', name: 'Mei Chen', avatarURL: '' },
  },
]
const TIMELINE: { label: string; event: AgentTimelineEvent }[] = [
  {
    label: 'participant_invited',
    event: CHANNEL_EVENTS[0],
  },
  {
    label: 'runtime_moved (fallback)',
    event: {
      kind: 'runtime_moved',
      at: iso(2),
      text: 'Moved from MacBook · Claude Code to Cloud · Codex: Claude Code was low on usage',
      from: { label: 'MacBook · Claude Code', provider: 'claude-code' },
      to: { label: 'Cloud · Codex', provider: 'codex' },
      reason: 'quota',
    },
  },
  {
    label: 'settings_changed',
    event: {
      kind: 'settings_changed',
      at: iso(1),
      text: 'You changed the model to Opus',
      by: { type: 'person', id: VIEWER, name: 'You', avatarURL: '' },
      form: 'changed',
      settings: [
        {
          setting: 'model',
          from: { value: 'sonnet', name: 'Sonnet' },
          to: { value: 'opus', name: 'Opus' },
        },
      ],
    },
  },
]

const botQuestion = {
  sessionId: 'bot-aria',
  title: 'Aria',
  avatar: 'aria',
  agentRuntime: 'claude-code' as const,
  inputRequest: {
    id: 'q1',
    category: 'approval',
    question: 'Which regions should the report cover?',
    body: 'The cost export has **us-east** and **eu-west**.',
    options: ['us-east', 'eu-west', 'Both'],
    askedAt: iso(6),
    status: 'open' as const,
  },
}

/* ---------- gallery chrome ---------- */

type Tag = 'bot' | 'task'
type Demo = {
  name: string
  file: string
  tags: Tag[]
  note?: string
  render: () => ReactNode
  /** The component inside the real message that hosts it in a chat. */
  inChat?: () => ReactNode
  wide?: boolean
}
type Section = { title: string; demos: Demo[] }
/** What a redesign supplies; its name, tags and file come from the actual demo it replaces. */
type Variant = Pick<Demo, 'render' | 'inChat' | 'note'>

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? (
      <div className="rounded-md border border-dashed border-red-400/60 p-3 text-[12px] text-red-500">
        Could not render: {this.state.error.message}
      </div>
    ) : (
      this.props.children
    )
  }
}

const TAG_STYLE: Record<Tag, string> = {
  bot: 'bg-[#d97757]/15 text-[#d97757]',
  task: 'bg-[#5b9cf5]/15 text-[#5b9cf5]',
}

function TagChip({ tag }: { tag: Tag }) {
  return (
    <span
      className={clsx(
        'rounded px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide',
        TAG_STYLE[tag],
      )}
    >
      {tag}
    </span>
  )
}

function DemoHeader({ demo }: { demo: Demo }) {
  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-line-control px-4 py-2.5">
      <h3 className="text-[13px] font-semibold text-primary">{demo.name}</h3>
      <div className="flex gap-1">
        {demo.tags.map((tag) => (
          <TagChip key={tag} tag={tag} />
        ))}
      </div>
      <code className="ml-auto truncate text-[11px] text-tertiary">{demo.file}</code>
    </header>
  )
}

function DemoBody({ variant }: { variant: Variant }) {
  return (
    <>
      {variant.note && <p className="px-4 pt-2 text-[12px] text-tertiary">{variant.note}</p>}
      <div className="min-w-0 p-4">
        <Boundary>{variant.render()}</Boundary>
      </div>
      {variant.inChat && (
        <div className="mt-auto min-w-0 border-t border-dashed border-line-control bg-surface-secondary/60 px-4 pb-4 pt-2">
          <div className="mb-3 text-[10.5px] font-semibold uppercase tracking-wide text-tertiary">
            In chat
          </div>
          <Boundary>{variant.inChat()}</Boundary>
        </div>
      )}
    </>
  )
}

function DemoCard({ demo, variant = demo }: { demo: Demo; variant?: Variant }) {
  return (
    <article
      className={clsx(
        'flex min-w-0 flex-col overflow-hidden rounded-xl border border-line-control bg-surface-primary',
        demo.wide && 'lg:col-span-2',
      )}
    >
      <DemoHeader demo={demo} />
      <DemoBody variant={variant} />
    </article>
  )
}

/** One component, its actual version beside its redesign. */
function CompareRow({ demo }: { demo: Demo }) {
  const redesign = REDESIGN[demo.name]

  return (
    <article className="overflow-hidden rounded-xl border border-line-control bg-surface-primary">
      <DemoHeader demo={demo} />
      <div className="grid grid-cols-1 lg:grid-cols-2 lg:divide-x divide-line-control">
        {(
          [
            ['Actual', demo],
            ['Redesign', redesign],
          ] as const
        ).map(([label, variant]) => (
          <div key={label} className="flex min-w-0 flex-col">
            <div className="px-4 pt-3 text-[10.5px] font-semibold uppercase tracking-wide text-tertiary">
              {label}
            </div>
            {variant ? (
              <DemoBody variant={variant} />
            ) : (
              <div className="m-4 flex flex-1 items-center justify-center rounded-lg border border-dashed border-line-control p-6 text-[12px] text-tertiary">
                Not redesigned yet
              </div>
            )}
          </div>
        ))}
      </div>
    </article>
  )
}

const ASK: Message = {
  id: 'ask',
  role: 'user',
  createdAt: NOW - 40_000,
  parts: [{ type: 'text', text: 'Can you take a look?' }],
}

/** A Task turn: the user's bubble, then the reply that carries `parts`. */
function TaskTurn({ parts, stopped = false }: { parts: Message['parts']; stopped?: boolean }) {
  const reply: Message = {
    id: 'reply',
    role: 'assistant',
    createdAt: NOW,
    parts,
    stoppedByUser: stopped,
  }

  return (
    <ConnectCardContext.Provider value={cardCtx}>
      <div className="flex flex-col gap-4">
        <UserMessage message={ASK} teamId={TEAM} />
        <AssistantMessage provider="claude-code"
          message={reply}
          streaming={false}
          now={NOW}
          teamId={TEAM}
          prevCreatedAt={ASK.createdAt}
          canReplyToQuestions
          isLatestReply
        />
      </div>
    </ConnectCardContext.Provider>
  )
}

/** One Bot chat post, in its bubble. */
function BotChatPost({
  message,
  onReply,
}: {
  message: AgentPersistedMessage
  onReply?: () => void
}) {
  return (
    <ChannelMessage
      message={message}
      agent={AGENTS.find((agent) => agent.sessionId === message.metadata?.sender.id)}
      at={Date.parse(message.createdAt ?? '')}
      first
      fresh={false}
      ownAgent={message.metadata?.sender.type === 'agent'}
      viewerId={VIEWER}
      teamId={TEAM}
      links={links}
      onOpenSession={noop}
      onReply={onReply}
    />
  )
}

const decision = (toolCallId: string, input: Record<string, unknown>): ToolPart => ({
  type: 'tool',
  toolCallId,
  toolName: 'request_user_decision',
  state: 'input-available',
  input,
})
const REPLY_TO = { authorName: 'Aria', text: 'Which regions should the report cover?' }
const MARKDOWN =
  '### Release notes\n\n1. **Desktop**: sidebar redesign\n2. *Web*: inbox navigation\n\n> Shipped on Tuesday.\n\n| Area | Status |\n| --- | --- |\n| CLI | ✅ |\n| Server | ⏳ |'

/* ---------- actual components ---------- */

const P = 'components/agent/panel/'
const C = 'components/channels/'

const ACTUAL: Section[] = [
  {
    title: 'Messages',
    demos: [
      {
        name: 'UserMessage · text',
        file: `${P}UserMessage.tsx`,
        tags: ['task'],
        render: () => <UserMessage message={userMessage} teamId={TEAM} />,
      },
      {
        name: 'UserMessage · uploaded files',
        file: `${P}UserMessage.tsx`,
        tags: ['task'],
        render: () => <UserMessage message={userWithFiles} teamId={TEAM} />,
      },
      {
        name: 'AssistantMessage · markdown reply',
        file: `${P}AssistantMessage.tsx`,
        tags: ['task'],
        render: () => (
          <AssistantMessage provider="claude-code"
            message={assistantText}
            streaming={false}
            now={NOW}
            teamId={TEAM}
            isLatestReply
          />
        ),
      },
      {
        name: 'AssistantMessage · folded work (thinking + tools)',
        file: `${P}AssistantMessage.tsx`,
        tags: ['task'],
        render: () => (
          <AssistantMessage provider="claude-code"
            message={assistantWork}
            streaming={false}
            now={NOW}
            teamId={TEAM}
            prevCreatedAt={NOW - 60_000}
          />
        ),
      },
      {
        name: 'AssistantMessage · streaming command',
        file: `${P}AssistantMessage.tsx`,
        tags: ['task'],
        render: () => (
          <AssistantMessage provider="claude-code" message={assistantStreaming} streaming now={NOW} teamId={TEAM} />
        ),
      },
      {
        name: 'AssistantMessage · failed tool',
        file: `${P}AssistantMessage.tsx`,
        tags: ['task'],
        render: () => (
          <AssistantMessage provider="claude-code" message={assistantError} streaming={false} now={NOW} teamId={TEAM} />
        ),
      },
      {
        name: 'AssistantMessage · thread badge (Task started)',
        file: `${P}ThreadBadge.tsx`,
        tags: ['task'],
        render: () => (
          <AssistantMessage provider="claude-code" message={assistantThread} streaming={false} now={NOW} teamId={TEAM} />
        ),
      },
      {
        name: 'MessageResponse · markdown body',
        file: 'components/agent/MessageResponse.tsx',
        tags: ['bot', 'task'],
        render: () => <MessageResponse teamId={TEAM}>{MARKDOWN}</MessageResponse>,
        inChat: () => (
          <div className="flex flex-col gap-6">
            <BotChatPost message={botPost('md-bot', MARKDOWN, 1)} />
            <TaskTurn parts={[{ type: 'text', text: MARKDOWN }]} />
          </div>
        ),
      },
      {
        name: 'ReplyQuote',
        file: `${P}ReplyQuote.tsx`,
        tags: ['bot', 'task'],
        render: () => (
          <div className="flex flex-col gap-3">
            <ReplyQuote
              reply={{ authorName: 'Aria', text: 'Which regions should the report cover?' }}
              mine={false}
            />
            <div className="user-message-bubble rounded-xl p-2">
              <ReplyQuote
                reply={{ authorName: 'Aria', text: 'Which regions should the report cover?' }}
                mine
              />
            </div>
          </div>
        ),
        inChat: () => (
          <div className="flex flex-col gap-4">
            <BotChatPost
              message={personPost('rq-mine', 'Both, please.', 2, VIEWER, { replyTo: REPLY_TO })}
            />
            <BotChatPost
              message={personPost('rq-other', 'us-east is enough for now.', 1, 'u-mei', {
                replyTo: REPLY_TO,
              })}
            />
            <UserMessage
              teamId={TEAM}
              message={{
                id: 'rq-task',
                role: 'user',
                createdAt: NOW,
                parts: [{ type: 'text', text: 'Both, please.' }],
                metadata: {
                  version: 1,
                  sender: { type: 'user', id: VIEWER, displayName: 'You' },
                  source: 'ngertiin',
                  sentAt: iso(0),
                  replyTo: REPLY_TO,
                },
              }}
            />
          </div>
        ),
      },
      {
        name: 'AgentEventMessage · channel wake',
        file: `${P}AgentEventMessage.tsx`,
        tags: ['task'],
        render: () => (
          <AgentEventMessage
            metadata={parseMessageMetadata({
              version: 1,
              sender: { type: 'system', id: 'channel:ops', displayName: 'ops' },
              source: 'agent.resource',
              sentAt: iso(2),
              channelPost: {
                id: 'post-7',
                sender: { type: 'user', id: 'u-mei', displayName: 'Mei Chen' },
                text: 'deploy failed on prod',
                more: 2,
              },
            })!}
            text="New messages in a Ngertiin channel (channelId ops)."
            teamId={TEAM}
            onOpenNgertiinLink={() => true}
          />
        ),
      },
      {
        name: 'AnsweredNotice',
        file: `${P}AnsweredNotice.tsx`,
        tags: ['task'],
        render: () => (
          <AnsweredNotice
            sentAt={iso(1)}
            notice={{
              requestId: 'q1',
              answeredBy: 'Mei Chen',
              question: 'Which regions should the report cover?',
              options: ['us-east', 'eu-west', 'Both'],
              answers: [{ question: 'Which regions should the report cover?', answer: 'Both' }],
            }}
          />
        ),
      },
      {
        name: 'EditMessageForm',
        file: `${P}EditMessageForm.tsx`,
        tags: ['task'],
        render: () => (
          <EditMessageForm text="Fix the scheduler Redis port." onCancel={noop} onSend={noop} />
        ),
      },
    ],
  },
  {
    title: 'Tools & activity',
    demos: [
      {
        name: 'ToolPartView · command done',
        file: `${P}ToolPartView.tsx`,
        tags: ['task'],
        render: () => <ToolPartView part={bash({ toolCallId: 't1' })} now={NOW} initiallyOpen />,
        inChat: () => (
          <TaskTurn
            parts={[bash({ toolCallId: 't1c' }), { type: 'text', text: 'All 412 tests pass.' }]}
          />
        ),
      },
      {
        name: 'ToolPartView · running',
        file: `${P}ToolPartView.tsx`,
        tags: ['task'],
        render: () => (
          <ToolPartView
            part={bash({
              toolCallId: 't2',
              state: 'input-available',
              completedAt: undefined,
              output: undefined,
            })}
            now={NOW}
          />
        ),
        inChat: () => (
          <div className="flex flex-col gap-4">
            <UserMessage message={ASK} teamId={TEAM} />
            <AssistantMessage provider="claude-code" message={assistantStreaming} streaming now={NOW} teamId={TEAM} />
          </div>
        ),
      },
      {
        name: 'ToolPartView · auto-authorized',
        file: `${P}ToolPartView.tsx`,
        tags: ['task'],
        render: () => (
          <ToolPartView
            part={bash({
              toolCallId: 't3',
              input: { command: 'git status' },
              output: 'nothing to commit, working tree clean',
              authorization: {
                decision: 'allow',
                layer: 'auto',
                triggeredBy: { kind: 'read_only' },
              },
            })}
            now={NOW}
            initiallyOpen
          />
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              bash({
                toolCallId: 't3c',
                input: { command: 'git status' },
                output: 'nothing to commit, working tree clean',
                authorization: {
                  decision: 'allow',
                  layer: 'auto',
                  triggeredBy: { kind: 'read_only' },
                },
              }),
              { type: 'text', text: 'The working tree is clean.' },
            ]}
          />
        ),
      },
      {
        name: 'ToolPartView · generic tool (input/output)',
        file: `${P}ToolPartView.tsx`,
        tags: ['task'],
        render: () => (
          <ToolPartView
            part={{
              type: 'tool',
              toolCallId: 't4',
              toolName: 'WebFetch',
              state: 'output-available',
              input: { url: 'https://status.example.com' },
              output: { status: 'operational' },
            }}
            now={NOW}
            initiallyOpen
          />
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              {
                type: 'tool',
                toolCallId: 't4c',
                toolName: 'WebFetch',
                state: 'output-available',
                input: { url: 'https://status.example.com' },
                output: { status: 'operational' },
              },
              { type: 'text', text: 'Every service is operational.' },
            ]}
          />
        ),
      },
      {
        name: 'ThinkingPartView',
        file: `${P}partChrome.tsx`,
        tags: ['task'],
        render: () => (
          <ThinkingPartView
            text="Check whether dotenv loads before the config module."
            live={false}
          />
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              { type: 'reasoning', text: 'Check whether dotenv loads before the config module.' },
              { type: 'text', text: 'dotenv loads after the config module, so the port is unset.' },
            ]}
          />
        ),
      },
      {
        name: 'TimelineEventLine',
        file: `${P}TimelineEventLine.tsx`,
        tags: ['bot', 'task'],
        render: () => (
          <div className="flex flex-col gap-3">
            {TIMELINE.map(({ label, event }) => (
              <div key={label}>
                <div className="mb-1 text-[10.5px] uppercase tracking-wide text-tertiary">
                  {label}
                </div>
                <TimelineEventLine event={event} teamId={TEAM} />
              </div>
            ))}
          </div>
        ),
      },
    ],
  },
  {
    title: 'Questions & cards',
    demos: [
      {
        name: 'ChoiceCard · approval',
        file: `${P}ChoiceCard.tsx`,
        tags: ['task'],
        render: () => (
          <ConnectCardContext.Provider value={cardCtx}>
            <ChoiceCard
              toolCallId="c1"
              category="approval"
              question="Merge the release branch?"
              body="CI is green and the changelog is ready."
              options={['Merge', 'Wait']}
              canAct
            />
          </ConnectCardContext.Provider>
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              decision('c1c', {
                category: 'approval',
                question: 'Merge the release branch?',
                body: 'CI is green and the changelog is ready.',
                options: ['Merge', 'Wait'],
              }),
            ]}
          />
        ),
      },
      {
        name: 'ChoiceCard · multi-select',
        file: `${P}ChoiceCard.tsx`,
        tags: ['task'],
        render: () => (
          <ConnectCardContext.Provider value={cardCtx}>
            <ChoiceCard
              toolCallId="c2"
              category="choice"
              question="Which environments should I deploy to?"
              options={['staging', 'production', 'preview']}
              multiSelect
              canAct
            />
          </ConnectCardContext.Provider>
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              decision('c2c', {
                category: 'choice',
                question: 'Which environments should I deploy to?',
                options: ['staging', 'production', 'preview'],
                multiSelect: true,
              }),
            ]}
          />
        ),
      },
      {
        name: 'SecretCard',
        file: `${P}SecretCard.tsx`,
        tags: ['task'],
        render: () => (
          <ConnectCardContext.Provider value={cardCtx}>
            <SecretCard
              toolCallId="s1"
              name="STRIPE_API_KEY"
              reason="Needed to read last month's invoices."
              state="open"
            />
          </ConnectCardContext.Provider>
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              decision('s1c', {
                category: 'credential',
                secretName: 'STRIPE_API_KEY',
                question: "Needed to read last month's invoices.",
              }),
            ]}
          />
        ),
      },
      {
        name: 'AssistantMessage · decision tool part',
        file: `${P}ConnectCard.tsx`,
        tags: ['task'],
        note: 'request_user_decision as it appears inside a reply.',
        render: () => (
          <ConnectCardContext.Provider value={cardCtx}>
            <AssistantMessage provider="claude-code"
              message={assistantDecision}
              streaming={false}
              now={NOW}
              teamId={TEAM}
              canReplyToQuestions
              isLatestReply
            />
          </ConnectCardContext.Provider>
        ),
      },
      {
        name: 'BotChatQuestion',
        file: `${C}BotChatQuestions.tsx`,
        tags: ['bot'],
        render: () => (
          <BotChatQuestion request={botQuestion} teamId={TEAM} onAnswer={noop} dismissible />
        ),
      },
    ],
  },
  {
    title: 'Status & errors',
    demos: [
      {
        name: 'TurnInterruptedPartView · error',
        file: `${P}TurnInterruptedPartView.tsx`,
        tags: ['task'],
        render: () => (
          <TurnInterruptedPartView
            part={interrupted(
              'error',
              "This runtime couldn't start on its computer. Install it there again, then resend your message.",
              'cli',
            )}
          />
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              interrupted(
                'error',
                "This runtime couldn't start on its computer. Install it there again, then resend your message.",
                'cli',
              ),
            ]}
          />
        ),
      },
      {
        name: 'TurnInterruptedPartView · usage limit',
        file: `${P}TurnInterruptedPartView.tsx`,
        tags: ['task'],
        render: () => (
          <TurnInterruptedPartView
            part={interrupted('error', 'Claude Code is out of usage until 4:00 PM.', 'usage_limit')}
          />
        ),
        inChat: () => (
          <TaskTurn
            parts={[
              interrupted('error', 'Claude Code is out of usage until 4:00 PM.', 'usage_limit'),
            ]}
          />
        ),
      },
      {
        name: 'TurnInterruptedPartView · timeout',
        file: `${P}TurnInterruptedPartView.tsx`,
        tags: ['task'],
        render: () => (
          <TurnInterruptedPartView part={interrupted('timeout', 'The agent stopped responding.')} />
        ),
        inChat: () => (
          <TaskTurn parts={[interrupted('timeout', 'The agent stopped responding.')]} />
        ),
      },
      {
        name: 'StoppedTurnEnding',
        file: `${P}StoppedTurnEnding.tsx`,
        tags: ['task'],
        render: () => <StoppedTurnEnding calls={3} />,
        inChat: () => (
          <TaskTurn
            stopped
            parts={[
              bash({ toolCallId: 'st1', input: { command: 'pnpm install' } }),
              bash({ toolCallId: 'st2', input: { command: 'pnpm build' } }),
              bash({ toolCallId: 'st3', input: { command: 'pnpm test' } }),
            ]}
          />
        ),
      },
      {
        name: 'FailureRow',
        file: `${P}FailureRow.tsx`,
        tags: ['task'],
        render: () => (
          <FailureRow onRetry={noop} onSwitchAgent={noop} copyText="connection reset">
            The agent lost its connection to the runtime.
          </FailureRow>
        ),
      },
      {
        name: 'ChannelReplyFailed',
        file: `${C}ChannelReplyFailed.tsx`,
        tags: ['bot'],
        render: () => (
          <ChannelReplyFailed
            event={
              {
                kind: 'agent_reply_failed',
                at: iso(1),
                text: 'Aria couldn’t reply: its Claude Code account is out of usage.',
                agentId: 'bot-aria',
                cause: 'usage_limit',
              } as AgentTimelineEvent
            }
            channelId={CHANNEL}
            teamId={TEAM}
            actionable
            ownedAgents={new Set(['bot-aria'])}
            onOpenSession={noop}
          />
        ),
      },
      {
        name: 'ConversationPlaceholder · unavailable',
        file: `${P}ConversationPlaceholder.tsx`,
        tags: ['task'],
        render: () => <ConversationPlaceholder unavailable onNewChat={noop} />,
      },
      {
        name: 'PresenceTag',
        file: 'components/agent/PresenceTag.tsx',
        tags: ['bot'],
        render: () => (
          <div className="flex flex-wrap items-center gap-3">
            <PresenceTag presence={{ state: 'online' }} />
            <PresenceTag presence={{ state: 'busy' }} />
            <PresenceTag presence={{ state: 'offline', reason: 'computer_offline' }} />
            <PresenceTag
              presence={{ state: 'offline', reason: 'usage_limit', resetsAt: iso(-90) }}
            />
          </div>
        ),
      },
    ],
  },
  {
    title: 'Bot chat',
    demos: [
      {
        name: 'ChannelMessages · conversation',
        file: `${C}ChannelMessages.tsx`,
        tags: ['bot'],
        wide: true,
        render: () => (
          <ChannelMessages
            botId="bot-aria"
            messages={CHANNEL_MESSAGES}
            events={CHANNEL_EVENTS}
            agents={AGENTS}
            viewerId={VIEWER}
            teamId={TEAM}
            channelId={CHANNEL}
            onOpenSession={noop}
            onReply={noop}
          />
        ),
      },
      {
        name: 'ChannelMessage · bot post',
        file: `${C}ChannelPost.tsx`,
        tags: ['bot'],
        render: () => (
          <ChannelMessage
            message={CHANNEL_MESSAGES[1]}
            at={NOW - 11 * 60_000}
            first
            fresh={false}
            ownAgent
            viewerId={VIEWER}
            teamId={TEAM}
            links={links}
            onOpenSession={noop}
            onReply={noop}
          />
        ),
      },
      {
        name: 'ChannelMessage · reply answered in Inbox',
        file: `${C}ChannelPost.tsx`,
        tags: ['bot'],
        render: () => (
          <ChannelMessage
            message={personPost('p9', 'Both', 1, VIEWER, {
              replyTo: { authorName: 'Aria', text: 'Which regions should the report cover?' },
              answeredIn: 'inbox',
              requestId: 'q1',
            })}
            at={NOW - 60_000}
            first
            fresh={false}
            ownAgent={false}
            viewerId={VIEWER}
            teamId={TEAM}
            links={links}
            onOpenSession={noop}
            answeredInInbox
          />
        ),
      },
      {
        name: 'Typing',
        file: `${C}ChannelTyping.tsx`,
        tags: ['bot'],
        note: 'Shows only while the Bot runtime is active.',
        render: () => <Typing agents={AGENTS} channelId={CHANNEL} botId="bot-aria" />,
      },
      {
        name: 'ChannelEmptyState · Bot preparing first reply',
        file: `${C}ChannelEmptyState.tsx`,
        tags: ['bot'],
        render: () => (
          <ChannelEmptyState
            faces={[BOT_FACE]}
            title="Aria"
            bot
            preparingFirstReply
            firstReplyFailed={false}
          />
        ),
      },
      {
        name: 'ChannelEmptyState · group chat',
        file: `${C}ChannelEmptyState.tsx`,
        tags: ['bot'],
        render: () => (
          <ChannelEmptyState
            faces={[BOT_FACE, PERSON_FACE]}
            title="Release crew"
            bot={false}
            preparingFirstReply={false}
            firstReplyFailed={false}
          />
        ),
      },
      {
        name: 'ChatIcon',
        file: `${C}channelParts.tsx`,
        tags: ['bot'],
        render: () => (
          <div className="flex items-center gap-4">
            <ChatIcon faces={[BOT_FACE]} title="Aria" size={32} />
            <ChatIcon faces={[BOT_FACE, PERSON_FACE]} title="Release crew" size={32} />
            <ChatIcon faces={[]} title="General" size={32} />
          </div>
        ),
      },
      {
        name: 'ReplyingBanner',
        file: `${C}channelParts.tsx`,
        tags: ['bot'],
        note: 'Sits above the composer; shown here over a placeholder bar.',
        render: () => (
          // The banner is absolute (bottom-full) over the composer it belongs to.
          <div className="relative pt-14">
            <ReplyingBanner
              reply={{ authorName: 'Aria', text: 'Which regions should the report cover?' }}
              onCancel={noop}
            />
            <div className="h-10 rounded-xl border border-line-control" />
          </div>
        ),
      },
      {
        name: 'ReplyButton',
        file: `${C}ReplyButton.tsx`,
        tags: ['bot'],
        note: 'Appears beside a post on hover; hover the posts below.',
        render: () => (
          <div className="group/post flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-state-hover">
            <span className="text-[13px]">Minutes are posted.</span>
            <ReplyButton onReply={noop} />
          </div>
        ),
        inChat: () => (
          <div className="flex flex-col gap-4">
            <BotChatPost message={CHANNEL_MESSAGES[1]} onReply={noop} />
            <BotChatPost message={CHANNEL_MESSAGES[0]} onReply={noop} />
          </div>
        ),
      },
      {
        name: 'BotIdentity',
        file: `${C}BotIdentity.tsx`,
        tags: ['bot'],
        render: () => (
          <div className="bot-hero relative flex max-w-[360px] flex-col items-center pt-16">
            <BotIdentity
              teamId={TEAM}
              bot="bot-aria"
              title="Aria"
              agent={{
                avatar: 'aria',
                avatarBackground: 'peach',
                provider: 'claude-code',
                presence: { state: 'online' },
              }}
              runtimeLabel="MacBook · Claude Code"
              owned
              onOpenTask={noop}
              canOpenDesktop={false}
              onEdited={noop}
            />
          </div>
        ),
      },
      {
        name: 'AgentAvatar',
        file: 'components/agent/AgentAvatar.tsx',
        tags: ['bot', 'task'],
        render: () => (
          <div className="flex items-center gap-3">
            <AgentAvatar
              agentId="bot-aria"
              avatar="aria"
              avatarBackground="peach"
              provider="claude-code"
              size={32}
            />
            <AgentAvatar
              agentId="bot-bima"
              avatar="bima"
              avatarBackground="sky"
              provider="codex"
              size={32}
            />
            <AgentAvatar agentId="task-1" provider="claude-code" size={32} />
          </div>
        ),
      },
    ],
  },
  {
    title: 'Composer',
    demos: [
      {
        name: 'Composer · compact',
        file: `${P}Composer.tsx`,
        tags: ['bot', 'task'],
        wide: true,
        render: () => <ComposerDemo draftKey="gallery-compact" />,
      },
      {
        name: 'Composer · hero (new chat)',
        file: `${P}Composer.tsx`,
        tags: ['task'],
        wide: true,
        render: () => <ComposerDemo variant="hero" newChat draftKey="gallery-hero" />,
      },
      {
        name: 'Composer · read-only',
        file: `${P}Composer.tsx`,
        tags: ['bot', 'task'],
        wide: true,
        render: () => <ComposerDemo readOnly draftKey="gallery-ro" />,
      },
      {
        name: 'QueuedStrip',
        file: `${P}QueuedStrip.tsx`,
        tags: ['task'],
        render: () => (
          <QueuedStrip
            items={[
              { id: 'q1', text: 'Also bump the chart version', filePaths: [] },
              { id: 'q2', text: 'And update the changelog', filePaths: ['CHANGELOG.md'] },
            ]}
            onRemove={noop}
            onSteer={noop}
            canSteer
          />
        ),
      },
      {
        name: 'DictationBar',
        file: `${P}DictationBar.tsx`,
        tags: ['bot', 'task'],
        render: () => (
          <DictationBar
            phase={{ kind: 'recording', startedAt: NOW - 7_400 }}
            elapsedMs={7_400}
            levels={Array.from({ length: 32 }, (_, i) => 0.2 + 0.6 * Math.abs(Math.sin(i / 3)))}
            onCancel={noop}
            onStop={noop}
            onSend={noop}
          />
        ),
      },
    ],
  },
]

/* ---------- redesigned components ---------- */

const ARIA: BubbleBot = {
  id: 'bot-aria',
  name: 'Aria',
  background: 'peach',
  avatar: newPixelAvatarId('aria'),
  provider: 'claude-code',
}
const BIMA: BubbleBot = {
  id: 'bot-bima',
  name: 'Bima Ops',
  background: 'sky',
  avatar: newPixelAvatarId('bima'),
  provider: 'codex',
}
const CITRA: BubbleBot = {
  id: 'bot-citra',
  name: 'Citra Review',
  background: 'mint',
  avatar: newPixelAvatarId('citra'),
  provider: 'claude-code',
}

const at = (minutesAgo: number) => NOW - minutesAgo * 60_000
const post = (id: string, text: string, minutesAgo: number, replyTo?: BubbleReply): BubblePost => ({
  id,
  text,
  at: at(minutesAgo),
  replyTo,
})
const CODE_MD =
  'Fixed. The NAT gateway is now counted once:\n\n```ts\nconst total = regions.reduce((sum, r) => sum + r.cost, 0)\n```\n\nRe-run with `pnpm report`.'

/** A group chat with three Bots and two people, grouped into runs; Replay re-runs the arrival. */
function RedesignConversation() {
  const [run, setRun] = useState(0)
  const runProps = { fresh: run > 0, teamId: TEAM }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setRun((n) => n + 1)}
          className="rounded-md border border-line-control px-2.5 py-1 text-[12px] text-secondary hover:bg-state-hover"
        >
          Replay arrival
        </button>
      </div>
      <div key={run} className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[post('r1', 'Can you post the standup minutes?', 12)]}
          {...runProps}
        />
        <BubbleRun
          sender={{ kind: 'bot', bot: ARIA }}
          posts={[
            post('r2', 'Minutes are posted. Three blockers, all on the release branch.', 11),
            post('r3', 'The worst is the **scheduler Redis port**; I opened a Task for it.', 11),
          ]}
          {...runProps}
        />
        <BubbleRun
          sender={{ kind: 'person', id: 'u-mei', name: 'Mei Chen' }}
          posts={[post('r4', 'Thanks! Who owns the k8s cost report?', 4)]}
          {...runProps}
        />
        <BubbleRun
          sender={{ kind: 'bot', bot: BIMA }}
          posts={[
            post(
              'r5',
              'I do. The draft is ready:\n\n- us-east: **$4,120**\n- eu-west: **$2,870**',
              3,
            ),
          ]}
          {...runProps}
        />
        <BubbleRun
          sender={{ kind: 'bot', bot: CITRA }}
          posts={[post('r6', 'I reviewed it. `eu-west` double-counts the NAT gateway.', 2)]}
          {...runProps}
        />
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[post('r7', 'Good catch.', 1), post('r8', 'Bima, can you fix it?', 1)]}
          {...runProps}
        />
        <BubbleTyping bot={BIMA} />
      </div>
    </div>
  )
}

/** A thread of replies, each quoting what it answers. */
function RedesignReplies() {
  const question = 'Which regions should the report cover?'
  const fromAria: BubbleReply = { id: 'rq-q', author: { kind: 'bot', bot: ARIA }, text: question }
  const mei = { kind: 'person', id: 'u-mei', name: 'Mei Chen' } as const

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'bot', bot: ARIA }}
          posts={[post('rq-q', question, 4)]}
          teamId={TEAM}
        />
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[post('rq-me', 'Both, please.', 3, fromAria)]}
          teamId={TEAM}
        />
        <BubbleRun
          sender={mei}
          posts={[post('rq-mei', 'us-east is enough for now.', 2, fromAria)]}
          teamId={TEAM}
        />
        <BubbleRun
          sender={{ kind: 'bot', bot: BIMA }}
          posts={[
            post('rq-bima', 'Noted, us-east only.', 1, {
              id: 'rq-mei',
              author: mei,
              text: 'us-east is enough for now.',
            }),
          ]}

          teamId={TEAM}
        />
        <BubbleRun
          sender={{ kind: 'bot', bot: CITRA }}
          posts={[
            post('rq-citra', 'I will re-check the numbers once it lands.', 0, {
              id: 'rq-me',
              author: { kind: 'me' },
              text: 'Both, please.',
            }),
          ]}

          teamId={TEAM}
        />
      </div>
    </div>
  )
}

/** Aria asks; pick an answer and your reply arrives, quoting the question. */
function RedesignQuestion() {
  const [answer, setAnswer] = useState<string>()
  const [round, setRound] = useState(0)
  const { question, body, options } = botQuestion.inputRequest

  return (
    <div className="flex flex-col gap-3">
      {/* No bubble: Aria's face and name, the question as a line beside them. */}
      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        <span className="self-start">
          <Face sender={{ kind: 'bot', bot: ARIA }} />
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[12px] font-medium text-secondary">{ARIA.name}</span>
          <AskLine
            key={round}
            request={{ category: 'approval', question, body, options }}
            agent={ARIA.name}
            context={{ author: 'Mei Chen', text: 'Can you draft the cost report for this week?' }}
            onAnswer={setAnswer}
            onSnooze={noop}
            onDismiss={noop}
          />
        </div>
      </div>
      {answer && (
        <>
          <BubbleRun
            sender={{ kind: 'me' }}
            posts={[
              post('bq2', answer, 0, {
                id: 'bq1',
                author: { kind: 'bot', bot: ARIA },
                text: question,
              }),
            ]}
            fresh
            teamId={TEAM}
          />
          <button
            type="button"
            onClick={() => {
              setAnswer(undefined)
              setRound(round + 1)
            }}
            className="self-start text-[12px] text-tertiary hover:text-secondary"
          >
            Reset
          </button>
        </>
      )}
    </div>
  )
}

/* ---------- Task redesigns ---------- */

/** The redesigned Task turn around `parts`, for a demo's "In chat". */
const exchange =
  (parts: Message['parts'], stopped = false) =>
  () => <TaskExchange ask={ASK} parts={parts} now={NOW} stopped={stopped} teamId={TEAM} />
const reply = (message: Message) => () => <TaskReply message={message} now={NOW} teamId={TEAM} />
const steps = (parts: Parameters<typeof TaskSteps>[0]['steps']) => () => (
  <TaskSteps steps={parts} now={NOW} openAll />
)

const AUTO_BASH = bash({
  toolCallId: 't3r',
  input: { command: 'git status' },
  output: 'nothing to commit, working tree clean',
  authorization: { decision: 'allow', layer: 'auto', triggeredBy: { kind: 'read_only' } },
})
const RUNNING_BASH = bash({
  toolCallId: 't2r',
  state: 'input-available',
  completedAt: undefined,
  output: undefined,
  liveOutput: { stdout: 'RUN  v3.2.0\n ✓ config.test.ts (4)\n', stderr: '' },
})
const FETCH: ToolPart = {
  type: 'tool',
  toolCallId: 't4r',
  toolName: 'WebFetch',
  state: 'output-available',
  input: { url: 'https://status.example.com' },
  output: { status: 'operational' },
}
const THOUGHT = {
  type: 'reasoning' as const,
  text: 'Check whether dotenv loads before the config module.',
}
const APPROVAL = {
  category: 'approval',
  question: 'Merge the release branch?',
  body: 'CI is green and the changelog is ready.',
  options: ['Merge', 'Wait'],
}
const ENVIRONMENTS = {
  category: 'choice',
  question: 'Which environments should I deploy to?',
  options: ['staging', 'production', 'preview'],
  multiSelect: true,
}
const CLI_ERROR = interrupted(
  'error',
  "This runtime couldn't start on its computer. Install it there again, then resend your message.",
  'cli',
)
const USAGE_ERROR = interrupted(
  'error',
  'Claude Code is out of usage until 4:00 PM.',
  'usage_limit',
)
const TIMEOUT = interrupted('timeout', 'The agent stopped responding.')

const TASK_REDESIGN: Partial<Record<string, Variant>> = {
  'UserMessage · text': {
    note: 'Your ask is the same bubble as in a Bot chat, so both kinds of chat read alike.',
    render: () => <TaskAsk message={userMessage} />,
    inChat: () => (
      <div className="flex flex-col gap-4">
        <TaskAsk message={userMessage} />
        <TaskReply message={assistantWork} now={NOW} teamId={TEAM} />
      </div>
    ),
  },
  'UserMessage · uploaded files': {
    note: 'Files ride above the bubble as pixel cards: a dog-eared page, the name, the size.',
    render: () => <TaskAsk message={userWithFiles} />,
  },
  'AssistantMessage · markdown reply': {
    note: 'No bubble: a reply is a page, under its runtime’s stepped tile, name and time.',
    render: reply(assistantText),
    inChat: () => (
      <div className="flex flex-col gap-4">
        <TaskAsk message={userMessage} />
        <TaskReply message={assistantText} now={NOW} teamId={TEAM} />
      </div>
    ),
  },
  'AssistantMessage · folded work (thinking + tools)': {
    note: 'The work folds into a strip, one pixel per step in its color: lilac thought, grey read, green ran. Click to unfold the rail.',
    render: reply(assistantWork),
  },
  'AssistantMessage · streaming command': {
    note: 'While it works the header says so, the strip blinks its live step, and the output streams in the open terminal.',
    render: () => <TaskReply message={assistantStreaming} now={NOW} teamId={TEAM} />,
  },
  'AssistantMessage · failed tool': {
    note: 'A red pixel in the strip; the failed step opens on its own, the error in the terminal.',
    render: reply(assistantError),
  },
  'AssistantMessage · thread badge (Task started)': {
    note: 'A pixel branch off the reply into the new Task’s card: its runtime, title, model and effort.',
    render: reply(assistantThread),
  },
  'AgentEventMessage · channel wake': {
    note: 'A bell, the channel’s pixel #, and the post that woke the Task in a tile.',
    render: () => <TaskWake channel="ops" from="Mei Chen" text="deploy failed on prod" more={2} />,
    inChat: () => (
      <div className="flex flex-col gap-4">
        <TaskWake channel="ops" from="Mei Chen" text="deploy failed on prod" more={2} />
        <TaskReply
          message={{
            id: 'wake-r',
            role: 'assistant',
            createdAt: NOW,
            parts: [
              bash({ toolCallId: 'wk1', input: { command: 'kubectl rollout status deploy/api' } }),
              {
                type: 'text',
                text: 'The rollout is stuck on a failing readiness probe. Rolling back.',
              },
            ],
          }}
          now={NOW}
          teamId={TEAM}
        />
      </div>
    ),
  },
  AnsweredNotice: {
    note: 'One centered line: who answered and where, the answer as a key.',
    render: () => (
      <TaskAnswered by="Mei Chen" question="Which regions should the report cover?" answer="Both" />
    ),
  },
  EditMessageForm: {
    note: 'The bubble itself becomes the field; it says what resending does before you do it.',
    render: () => <TaskEdit text="Fix the scheduler Redis port." />,
  },
  'ToolPartView · command done': {
    note: 'A step on the rail: its pixel, the verb, the command, how long. Open, a stepped terminal with the prompt.',
    render: steps([bash({ toolCallId: 't1r' })]),
    inChat: exchange([bash({ toolCallId: 't1rc' }), { type: 'text', text: 'All 412 tests pass.' }]),
  },
  'ToolPartView · running': {
    note: 'The pixel blinks, the time counts up, and a pixel cursor sits at the end of the output.',
    render: steps([RUNNING_BASH]),
    inChat: () => (
      <div className="flex flex-col gap-4">
        <TaskAsk message={ASK} />
        <TaskReply message={assistantStreaming} now={NOW} teamId={TEAM} />
      </div>
    ),
  },
  'ToolPartView · auto-authorized': {
    note: 'A green pixel shield, “auto”, on the step; hover for why it ran without asking.',
    render: steps([AUTO_BASH]),
    inChat: exchange([AUTO_BASH, { type: 'text', text: 'The working tree is clean.' }]),
  },
  'ToolPartView · generic tool (input/output)': {
    note: 'Any tool reads as a sentence: “Fetched status.example.com”; the result opens below.',
    render: steps([FETCH]),
    inChat: exchange([FETCH, { type: 'text', text: 'Every service is operational.' }]),
  },
  ThinkingPartView: {
    note: 'A thought is a lilac pixel and its words in italics, on the same rail as the tools.',
    render: steps([THOUGHT]),
    inChat: exchange([
      THOUGHT,
      { type: 'text', text: 'dotenv loads after the config module, so the port is unset.' },
    ]),
  },
  'ChoiceCard · approval': {
    note: 'One ask for Inbox, Bot and Task, as a command-line prompt: ❯ cursor, numbered answers, the message it answers quoted as a comment. 1–9 answer too.',
    render: () => (
      <AskLine
        request={APPROVAL}
        agent="Claude Code"
        context={{ author: 'You', text: 'Merge it once CI is green' }}
        keys
      />
    ),
    inChat: exchange([decision('c1r', APPROVAL)]),
  },
  'ChoiceCard · multi-select': {
    note: 'Pick any with [x], then [enter] send.',
    render: () => <AskLine request={ENVIRONMENTS} agent="Claude Code" />,
    inChat: exchange([decision('c2r', ENVIRONMENTS)]),
  },
  SecretCard: {
    note: 'A password prompt: the value goes to the vault, the agent only sees its name.',
    render: () => (
      <AskLine
        request={{
          category: 'credential',
          secretName: 'STRIPE_API_KEY',
          question: "Needed to read last month's invoices.",
        }}
        agent="Claude Code"
      />
    ),
    inChat: exchange([
      decision('s1r', {
        category: 'credential',
        secretName: 'STRIPE_API_KEY',
        question: "Needed to read last month's invoices.",
      }),
    ]),
  },
  'AssistantMessage · decision tool part': {
    note: 'request_user_decision inside a reply: the frame stands in the page where the agent paused.',
    render: reply(assistantDecision),
  },
  'TurnInterruptedPartView · error': {
    note: 'Broken: a red pixel frame, a pixel ✕, and the ways forward.',
    render: () => <TaskHalt tone="error" text={CLI_ERROR.message} onRetry={noop} onSwitch={noop} />,
    inChat: exchange([CLI_ERROR]),
  },
  'TurnInterruptedPartView · usage limit': {
    note: 'Waiting fixes it: amber, an empty pixel battery, and when usage comes back.',
    render: () => (
      <TaskHalt
        tone="usage"
        text={USAGE_ERROR.message}
        resetsAt={iso(-90)}
        onRetry={noop}
        onSwitch={noop}
      />
    ),
    inChat: exchange([USAGE_ERROR]),
  },
  'TurnInterruptedPartView · timeout': {
    note: 'Amber with a pixel hourglass; Retry is the one way forward.',
    render: () => <TaskHalt tone="timeout" text={TIMEOUT.message} onRetry={noop} />,
    inChat: exchange([TIMEOUT]),
  },
  StoppedTurnEnding: {
    note: 'The reply ends on a pixel stop between dashed rules, like the end of a tape.',
    render: () => <TaskStopped calls={3} />,
    inChat: exchange(
      [
        bash({ toolCallId: 'st1r', input: { command: 'pnpm install' } }),
        bash({ toolCallId: 'st2r', input: { command: 'pnpm build' } }),
        bash({ toolCallId: 'st3r', input: { command: 'pnpm test' } }),
      ],
      true,
    ),
  },
  FailureRow: {
    note: 'The same red frame as a broken turn, with the details one click away to copy.',
    render: () => (
      <TaskHalt
        tone="error"
        text="The agent lost its connection to the runtime."
        onRetry={noop}
        onSwitch={noop}
        copyText="connection reset"
      />
    ),
  },
  'ConversationPlaceholder · unavailable': {
    note: 'An empty pixel frame where the chat was, why, and a way to start fresh.',
    render: () => <TaskUnavailable onNewChat={noop} />,
  },
  'Composer · hero (new chat)': {
    note: 'A pixel spark and one question over the redesigned composer; ways to start beneath it.',
    render: () => <TaskHero />,
  },
  QueuedStrip: {
    note: 'Queued messages tuck under the composer’s card as “Up next”; hover one to steer it in now.',
    render: () => (
      <TaskQueue
        items={[
          { id: 'q1', text: 'Also bump the chart version', filePaths: [] },
          { id: 'q2', text: 'And update the changelog', filePaths: ['CHANGELOG.md'] },
        ]}
      />
    ),
  },
}

/** Keyed by the actual demo's `name`, so each redesign pairs with the component it replaces. */
const REDESIGN: Partial<Record<string, Variant>> = {
  ...TASK_REDESIGN,
  DictationBar: {
    note: 'The take fills the composer card: a wide waveform where the words would be, then the timer and Done / Cancel with their keys. ↑ stays where Send is.',
    render: () => (
      <div className="flex flex-col gap-5">
        <BotDictation
          phase={{ kind: 'recording', startedAt: NOW - 31_000 }}
          elapsedMs={31_000}
          levels={Array.from({ length: 120 }, (_, i) =>
            i % 7 < 3 ? 0 : 0.25 + 0.7 * Math.abs(Math.sin(i * 1.7) * Math.cos(i / 5)),
          )}
          onCancel={noop}
          onStop={noop}
          onSend={noop}
        />
        <BotDictation
          phase={{ kind: 'transcribing' }}
          elapsedMs={31_000}
          levels={[]}
          onCancel={noop}
          onStop={noop}
          onSend={noop}
        />
      </div>
    ),
    inChat: () => <BotComposer bot={ARIA} />,
  },
  'Composer · compact': {
    note: 'A flat card for the message and its everyday actions, resting on a bar for the Bot’s setup: its computer and the tools it may use. Without a computer, the bar asks to attach one.',
    render: () => (
      <div className="flex flex-col gap-5">
        <BotComposer bot={ARIA} />
        <div>
          <div className="mb-1.5 text-[10.5px] uppercase tracking-wide text-tertiary">
            No computer attached
          </div>
          <BotComposer bot={ARIA} attached={false} />
        </div>
      </div>
    ),
  },
  'Composer · read-only': {
    note: 'The card alone, locked, saying who can write here.',
    render: () => <BotComposer bot={ARIA} readOnly />,
  },
  'ChannelMessage · bot post': {
    note: 'Name and time inside the bubble, a tail on the last one, the Bot’s color.',
    render: () => (
      <BubbleRun
        sender={{ kind: 'bot', bot: ARIA }}
        posts={[post('p1', 'Minutes are posted. Three blockers, all on the release branch.', 11)]}
        teamId={TEAM}
      />
    ),
    inChat: () => <RedesignConversation />,
  },
  'ChannelMessages · conversation': {
    note: 'Posts in a row from one sender group into one block; the face sits by the last.',
    render: () => <RedesignConversation />,
  },
  'MessageResponse · markdown body': {
    note: 'Markdown in a bubble: tighter, list markers and quote bar in the Bot’s color, tables and code on a wash of the text color.',
    render: () => (
      <div className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'bot', bot: ARIA }}
          posts={[post('md1', MARKDOWN, 3)]}
          teamId={TEAM}
        />
        <BubbleRun
          sender={{ kind: 'bot', bot: BIMA }}
          posts={[post('md2', CODE_MD, 1)]}
          teamId={TEAM}
        />
      </div>
    ),
  },
  ReplyQuote: {
    note: 'In the quoted author’s color. Click one to jump to the post it quotes.',
    render: () => <RedesignReplies />,
  },
  'ChannelMessage · reply answered in Inbox': {
    note: 'The quote is inline as in any reply; “Inbox” sits with the time, so the answer reads as a normal message.',
    render: () => (
      <div className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'bot', bot: ARIA }}
          posts={[post('ai-q', 'Which regions should the report cover?', 3)]}
          teamId={TEAM}
        />
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[
            {
              ...post('ai-a', 'Both', 1, {
                id: 'ai-q',
                author: { kind: 'bot', bot: ARIA },
                text: 'Which regions should the report cover?',
              }),
              answeredInInbox: true,
            },
          ]}
          teamId={TEAM}
        />
      </div>
    ),
  },
  TimelineEventLine: {
    note: 'Centered between the bubbles, as a chat shows a service message; the sentence is unchanged.',
    render: () => (
      <div className="flex flex-col gap-3">
        {TIMELINE.map(({ label, event }) => (
          <div key={label}>
            <div className="mb-1 text-[10.5px] uppercase tracking-wide text-tertiary">{label}</div>
            <BubbleEvent event={event} teamId={TEAM} />
          </div>
        ))}
      </div>
    ),
    inChat: () => (
      <div className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[post('ev1', 'Can you post the standup minutes?', 14)]}
          teamId={TEAM}
        />
        <BubbleEvent event={CHANNEL_EVENTS[0]} teamId={TEAM} />
        <BubbleRun
          sender={{ kind: 'person', id: 'u-mei', name: 'Mei Chen' }}
          posts={[post('ev2', 'Hi all!', 12)]}
          teamId={TEAM}
        />
        <BubbleEvent event={TIMELINE[2].event} teamId={TEAM} />
        <BubbleRun
          sender={{ kind: 'bot', bot: ARIA }}
          posts={[post('ev3', 'Minutes are posted. Three blockers, all on the release branch.', 1)]}
          teamId={TEAM}
        />
      </div>
    ),
  },
  ChannelReplyFailed: {
    note: 'In the Bot’s own place: its face greyed, a pixel frame where its reply would be, then the fixes.',
    render: () => (
      <BubbleFailed
        bot={ARIA}
        text="Its Claude Code account is out of usage."
        resetsAt={iso(-90)}
        onSwitchRuntime={noop}
        onRetry={noop}
      />
    ),
    inChat: () => (
      <div className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[post('rf1', 'Aria, can you post the standup minutes?', 2)]}
          teamId={TEAM}
        />
        <BubbleFailed
          bot={ARIA}
          text="Its Claude Code account is out of usage."
          resetsAt={iso(-90)}
          onSwitchRuntime={noop}
          onRetry={noop}
        />
      </div>
    ),
  },
  PresenceTag: {
    note: 'A pixel LED: lit, blinking while busy, amber when it needs a wait, hollow when it cannot run.',
    render: () => (
      <div className="flex flex-wrap items-center gap-3">
        <PixelPresence presence={{ state: 'online' }} />
        <PixelPresence presence={{ state: 'busy' }} />
        <PixelPresence presence={{ state: 'offline', reason: 'computer_offline' }} />
        <PixelPresence presence={{ state: 'offline', reason: 'usage_limit', resetsAt: iso(-90) }} />
      </div>
    ),
    inChat: () => (
      <div className="flex w-64 flex-col gap-1">
        {(
          [
            [ARIA, { state: 'online' }],
            [BIMA, { state: 'busy' }],
            [CITRA, { state: 'offline', reason: 'usage_limit', resetsAt: iso(-90) }],
          ] as const
        ).map(([bot, presence]) => (
          <div
            key={bot.id}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-state-hover"
          >
            <AgentAvatar
              agentId={bot.id}
              avatar={bot.avatar}
              avatarBackground={bot.background}
              provider={bot.provider}
              size={24}
            />
            <span className="flex-1 truncate text-[13px] text-main">{bot.name}</span>
            <PixelPresence presence={presence} />
          </div>
        ))}
      </div>
    ),
  },
  BotChatQuestion: {
    note: 'No bubble: the same ask as in a Task and the Inbox, under Aria’s face, quoting Mei’s message. Pick one to see the reply.',
    render: () => <RedesignQuestion />,
  },
  'ChannelEmptyState · Bot preparing first reply': {
    note: 'Centered, as a chat app opens an empty chat; the Bot is already writing its first reply below.',
    render: () => (
      <div className="flex flex-col gap-2">
        <BubbleIntro
          icon={
            <PixelAvatar
              id={ARIA.id}
              avatar={ARIA.avatar}
              background={ARIA.background}
              provider={ARIA.provider}
              size={64}
            />
          }
          title="Aria"
        >
          <p>
            This is your conversation with Aria. Talk about what you want help with, and shape how
            you work together.
          </p>
        </BubbleIntro>
        <BubbleTyping bot={ARIA} />
      </div>
    ),
  },
  'ChannelEmptyState · group chat': {
    note: 'The group’s tile, its name, and who is in it.',
    render: () => (
      <BubbleIntro
        icon={<GroupIcon faces={[BOT_FACE, PERSON_FACE]} title="Release crew" size={64} />}
        title="Release crew"
      >
        <p>
          Everyone here sees each message and decides for themselves whether to reply, as in any
          group chat.
        </p>
        <p className="flex items-center justify-center gap-1.5 text-tertiary">
          <GroupIcon faces={[BOT_FACE]} title="Aria" size={16} /> Aria
          <span aria-hidden>·</span>
          <GroupIcon faces={[PERSON_FACE]} title="Mei Chen" size={16} /> Mei Chen
        </p>
      </BubbleIntro>
    ),
  },
  ChatIcon: {
    note: 'One member: their face. Several: their faces on a tile with stepped corners. A channel: a pixel # in its own tint.',
    render: () => (
      <div className="flex items-center gap-4">
        <GroupIcon faces={[BOT_FACE]} title="Aria" size={36} />
        <GroupIcon faces={[BOT_FACE, PERSON_FACE]} title="Release crew" size={36} />
        <GroupIcon faces={[BOT_FACE, PERSON_FACE, CITRA_FACE]} title="Review" size={36} />
        <GroupIcon faces={[]} title="General" size={36} />
        <GroupIcon faces={[]} title="Ops" size={36} />
      </div>
    ),
  },
  ReplyButton: {
    note: 'A pixel reply key beside the bubble, on the side away from its sender; hover a bubble.',
    render: () => (
      <div className="flex flex-col gap-3">
        <BubbleRun
          sender={{ kind: 'bot', bot: ARIA }}
          posts={[post('rb1', 'Minutes are posted. Three blockers, all on the release branch.', 2)]}
          onReply={noop}
          teamId={TEAM}
        />
        <BubbleRun
          sender={{ kind: 'me' }}
          posts={[post('rb2', 'Aria, can you post the standup minutes?', 1)]}
          onReply={noop}
          teamId={TEAM}
        />
      </div>
    ),
  },
  BotIdentity: {
    note: 'Its face on a pixel stage in its tint; presence and runtime under the name; Task, Desktop and Edit as tiles.',
    render: () => (
      <div className="max-w-[320px]">
        <BotProfile
          bot={ARIA}
          status={<PixelPresence presence={{ state: 'online' }} />}
          runtimeLabel="MacBook · Claude Code"
          onOpenTask={noop}
          onOpenDesktop={noop}
          onEdit={noop}
        />
      </div>
    ),
  },
  AgentAvatar: {
    note: 'The runtime on a square pixel badge; a Task, with no face, shows its runtime on a stepped tile.',
    render: () => (
      <div className="flex items-end gap-4">
        {[24, 32, 48].map((size) => (
          <PixelAvatar
            key={size}
            id={ARIA.id}
            avatar={ARIA.avatar}
            background={ARIA.background}
            provider={ARIA.provider}
            size={size}
          />
        ))}
        <PixelAvatar
          id={BIMA.id}
          avatar={BIMA.avatar}
          background={BIMA.background}
          provider={BIMA.provider}
          size={32}
        />
        <PixelAvatar id="task-1" provider="claude-code" size={32} />
      </div>
    ),
  },
  Typing: {
    note: 'Three dots bounce in the Bot’s bubble.',
    render: () => <BubbleTyping bot={ARIA} />,
  },
}

/* ---------- page ---------- */

type View = 'actual' | 'redesign' | 'compare' | 'inbox'
type Filter = 'all' | Tag

/** A choice kept in the URL's query, so a reload keeps it; the first value is the default and is left out. */
function useQueryChoice<T extends string>(key: string, values: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    const found = new URLSearchParams(location.search).get(key)

    return values.find((v) => v === found) ?? values[0]
  })
  const set = (next: T) => {
    const url = new URL(location.href)

    if (next === values[0]) url.searchParams.delete(key)
    else url.searchParams.set(key, next)
    history.replaceState(null, '', url)
    setValue(next)
  }

  return [value, set] as const
}

/** How a redesigned Bot bubble shows its color; every redesign demo follows it. */
const BUBBLE_STYLES: [string, string][] = [
  ['neutral', 'A · Neutral'],
  ['accent', 'B · Accent'],
  ['outline', 'C · Outline'],
]

function Gallery() {
  const [view, setView] = useQueryChoice<View>('view', ['actual', 'redesign', 'compare', 'inbox'])
  const [filter, setFilter] = useQueryChoice<Filter>('filter', ['all', 'bot', 'task'])
  const [bubble, setBubble] = useQueryChoice(
    'bubble',
    BUBBLE_STYLES.map(([value]) => value),
  )
  const sections = ACTUAL.map((s) => ({
    ...s,
    demos: s.demos.filter(
      (d) =>
        (filter === 'all' || d.tags.includes(filter)) && (view !== 'redesign' || REDESIGN[d.name]),
    ),
  })).filter((s) => s.demos.length > 0)
  const redesigned = ACTUAL.flatMap((s) => s.demos).filter((d) => REDESIGN[d.name]).length
  const total = ACTUAL.reduce((n, s) => n + s.demos.length, 0)

  useEffect(() => {
    document.title = 'Chat Gallery'
  }, [])

  return (
    <div
      data-bubble={bubble}
      className="h-screen overflow-y-auto bg-surface-secondary text-primary"
    >
      <div className="mx-auto max-w-6xl px-4 py-8">
        <header className="mb-6 flex flex-wrap items-end gap-4">
          <div>
            <h1 className="text-[22px] font-semibold">Chat Gallery</h1>
            <p className="text-[13px] text-tertiary">
              Components used in Bot chats and Tasks · {redesigned}/{total} redesigned
            </p>
          </div>
          <div className="ml-auto flex flex-wrap gap-2">
            <Segmented
              value={view}
              onChange={setView}
              options={[
                ['actual', 'Actual'],
                ['redesign', 'Redesign'],
                ['compare', 'Side by side'],
                ['inbox', 'Inbox'],
              ]}
            />
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                ['all', 'All'],
                ['bot', 'Bot'],
                ['task', 'Task'],
              ]}
            />
            {view !== 'actual' && (
              <Segmented value={bubble} onChange={setBubble} options={BUBBLE_STYLES} />
            )}
            <ThemeToggle />
          </div>
        </header>
        {view === 'inbox' && <InboxSimulation />}
        {view === 'redesign' && sections.length === 0 && (
          <div className="rounded-xl border border-dashed border-line-control p-10 text-center text-[13px] text-tertiary">
            Redesigned components will appear here.
          </div>
        )}
        {view !== 'inbox' &&
          sections.map((section) => (
            <section key={section.title} className="mb-10">
              <h2 className="mb-3 text-[15px] font-semibold">
                {section.title} <span className="text-tertiary">· {section.demos.length}</span>
              </h2>
              {view === 'compare' ? (
                <div className="flex flex-col gap-4">
                  {section.demos.map((demo) => (
                    <CompareRow key={demo.name} demo={demo} />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {section.demos.map((demo) => (
                    <DemoCard
                      key={demo.name}
                      demo={demo}
                      variant={view === 'redesign' ? REDESIGN[demo.name] : demo}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
      </div>
    </div>
  )
}

/** Flips the page between themes, so a redesign is checked in both. */
function ThemeToggle() {
  const { resolved } = useTheme()
  const [theme, setTheme] = useState(resolved)

  // Only this page's class: the app's saved theme preference stays as it is.
  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light')
  }, [theme])

  return (
    <Segmented
      value={theme}
      onChange={setTheme}
      options={[
        ['light', 'Light'],
        ['dark', 'Dark'],
      ]}
    />
  )
}

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (value: T) => void
  options: [T, string][]
}) {
  return (
    <div className="flex rounded-lg border border-line-control bg-surface-primary p-0.5 text-[12.5px]">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={clsx(
            'rounded-md px-3 py-1',
            value === key
              ? 'bg-state-selected font-medium text-primary'
              : 'text-tertiary hover:text-secondary',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <Gallery />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
)
