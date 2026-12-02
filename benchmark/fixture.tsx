import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import '../apps/web/src/index.css'
import '../apps/web/src/styles/transitions-root.css'
import '../apps/web/src/styles/transitions.css'
import '../apps/web/src/styles/chat-redesign.css'
import parameters from './parameters.json'

const team = 'benchmark-team'
const user = { id: 'benchmark-user', name: 'Benchmark' }
const noop = () => {}
const date = (i: number) => new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()
const text = (i: number) =>
  `Message ${i} — **Project update**\n\n- Review queue and check the latest result.\n- Confirm the remaining work.\n\n\`\`\`ts\nconst item = { id: ${i}, status: 'ready' }\n\`\`\``
const fixtureMessages = (id: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `${id}-message-${i}`,
    role: i % 2 ? 'assistant' : 'user',
    createdAt: date(i),
    parts: [{ type: 'text', text: text(i) }],
    metadata: {
      version: 1,
      sender: {
        type: i % 2 ? 'agent' : 'user',
        id: i % 2 ? 'benchmark-bot' : user.id,
        displayName: i % 2 ? 'Agent' : 'Benchmark',
        ...(i % 2 ? { agentRuntime: 'codex' } : {}),
      },
      source: i % 2 ? 'agent.thread' : 'ngertiin',
      sentAt: date(i),
      ...(i % 2 ? { sourceSessionId: 'benchmark-bot' } : {}),
    },
  }))
const summary = (ix: number) => ({
  sessionId: `bot-${ix}`,
  kind: 'channel',
  title: `Bot ${ix}`,
  firstMessage: '',
  messageCount: parameters.messagesPerChannel,
  createdAt: date(0),
  lastActiveAt: date(1),
  isOwner: true,
  readOnly: true,
  faces: [],
  agentSessionIds: [],
})
const summaries = Array.from({ length: parameters.threads }, (_, ix) => summary(ix))
const metrics = { detailReads: 0, probes: 0 }
let windowCount = 30
let windowEdit = false
let windowDenied = false
let lastWireBytes = 0
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
window.api = new Proxy(
  {},
  {
    get(_target, key) {
      if (key === 'agentGetConversation')
        return async (id: string, _team: string, opts: any) => {
          await wait(parameters.fixtureLatencyMs)
          if (opts?.messages === 'omit') metrics.probes++
          else metrics.detailReads++
          if (id.startsWith('window-test-')) {
            if (windowDenied) throw new Error('Benchmark permission denied')
            const all = fixtureMessages(id, windowCount)
            if (windowEdit) all[15].parts[0].text = 'edited'
            const messages = all.slice(-opts.tail)
            const baseIndex = windowCount - messages.length
            const hashes = messages.map((message) =>
              (Number(message.id.split('-').at(-1)) * 2 + (message.parts[0].text === 'edited' ? 1 : 0)).toString(16).padStart(32, '0'),
            )
            const [oldBase, ...oldHashes] = (opts.knownMessages ?? '').split(':')
            let reused = 0
            if (opts.knownMessages && baseIndex >= Number(oldBase)) {
              while (reused < hashes.length && hashes[reused] === oldHashes[baseIndex - Number(oldBase) + reused]) reused++
            }
            const result = {
              ...summary(0), sessionId: id, kind: 'task', messageCount: windowCount,
              messages: messages.slice(reused), messagesFirstIndex: baseIndex + reused,
              messageWindow: { baseIndex, hashes, reused },
            }
            lastWireBytes = JSON.stringify(result).length
            return result
          }
          const row = summaries.find((s) => s.sessionId === id)!
          return {
            ...row,
            messages:
              opts?.messages === 'omit'
                ? []
                : fixtureMessages(id, parameters.messagesPerChannel).slice(-opts?.tail || 0),
            timelineEvents: [],
            transcriptUpdatedAt: date(1),
          }
        }
      if (key === 'agentGetConversationMessages')
        return async (id: string, opts: { before: number; limit: number }) => ({
          firstIndex: Math.max(0, opts.before - opts.limit),
          messages: fixtureMessages(id + '-earlier', opts.before).slice(-opts.limit),
        })
      if (key === 'fileTransferListDownloads') return async () => ({ groups: [] })
      if (key === 'agentGetConversationParticipants')
        return async () => ({ participants: [], generalAccess: 'none' })
      if (key === 'agentListChannelAgents') return async () => ({ agents: [] })
      if (key === 'agentListConversations')
        return async () => ({ conversations: summaries, nextCursor: null })
      if (key === 'agentFollowChanges') return () => noop
      if (key === 'onAgentChanges')
        return (cb: any) => {
          queueMicrotask(() => cb({ teamId: team, sessionId: null, connected: true }))
          return noop
        }
      if (typeof key === 'string' && key.startsWith('on')) return () => noop
      return async () => []
    },
  },
) as any
const { queryClient } = await import('../apps/web/src/lib/query/client')
const { queryKeys } = await import('../apps/web/src/lib/query/keys')
const { ChannelPane } = await import('../apps/web/src/components/channels/ChannelPane')
const { Conversation } = await import('../apps/web/src/components/agent/panel/Conversation')
const { EMPTY_CREDENTIAL_ACCESS } = await import('../apps/web/src/components/agent/panel/constants')
const { ThemeProvider } = await import('../apps/web/src/hooks/ThemeProvider')
const { ToastProvider } = await import('../apps/web/src/components/ui/ToastProvider')
const { CurrentUserContext } = await import('../apps/web/src/hooks/useCurrentUser')
queryClient.setQueryData(queryKeys.agentSessions(team), summaries)
const task = {
  id: 'task',
  sessionId: 'task',
  title: 'Benchmark task',
  messages: fixtureMessages('task', parameters.taskMessages).map(({ metadata, ...m }) => ({
    ...m,
    createdAt: Date.parse(m.createdAt),
  })),
  streaming: false,
  streamId: null,
  streamStartedAt: null,
  connected: true,
  error: null,
  autoResumeAttempts: 0,
  credentialAccess: EMPTY_CREDENTIAL_ACCESS,
  agentRuntime: 'codex',
} as any
function Fixture() {
  const [id, setId] = useState('bot-0')
  const [revision, setRevision] = useState(0)
  const [historyTest, setHistoryTest] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    Object.assign(window, {
      benchmark: {
        select: setId,
        stream: () => setRevision((r) => r + 1),
        soakTask: async (wave: number) => {
          const { readTaskWindow } = await import('../apps/web/src/lib/query/conversationWindow')
          await readTaskWindow('window-test-' + (wave % parameters.threads), team, 30)
        },
        showHistory: () => { setId('task'); setHistoryTest(true) },
        verifyWindow: async () => {
          const { readTaskWindow } = await import('../apps/web/src/lib/query/conversationWindow')
          const { fromPersistedMessages } = await import('../apps/web/src/components/agent/panel/persistence')
          const { setStorageAccount } = await import('../apps/web/src/app/accountStorage')
          const { rememberChatPosition } = await import('../apps/web/src/components/agent/panel/chatScrollMemory')
          const id = 'window-test-1'
          const cold = await readTaskWindow(id, team, 30)
          const coldBytes = lastWireBytes
          const warm = await readTaskWindow(id, team, 30)
          const warmBytes = lastWireBytes
          const same = fromPersistedMessages(cold.messages)[0] === fromPersistedMessages(warm.messages)[0]
          if (!same || warm.messages.length !== 30 || warm.messageWindow?.reused !== 30) throw Error('Shared Task snapshot failed')
          windowCount++
          const append = await readTaskWindow(id, team, 30)
          if (append.messagesFirstIndex !== 1 || append.messageWindow?.reused !== 29 || append.messages.at(-1)?.id !== id + '-message-30') throw Error('Append delta failed')
          windowEdit = true
          const edit = await readTaskWindow(id, team, 30)
          if (edit.messages.find(m => m.id === id + '-message-15')?.parts[0]?.text !== 'edited') throw Error('Edit delta failed')
          windowDenied = true
          let denied = false
          try { await readTaskWindow(id, team, 30) } catch { denied = true }
          if (!denied || queryClient.getQueryData(queryKeys.taskWindow(team, id))) throw Error('Permission failure retained snapshot')
          windowDenied = false
          for (let i = 0; i < 12; i++) await readTaskWindow('window-test-' + i, team, 30)
          await Promise.resolve()
          const cached = queryClient.getQueryCache().getAll().filter(q => ['channel', 'task-window'].includes(String(q.queryKey[2])) && q.getObserversCount() === 0).length
          if (cached > 5) throw Error('Shared cache exceeded budget')
          setStorageAccount('benchmark@example.invalid')
          rememberChatPosition('persistence-test', { id: 'safe-row', offset: 3, pixel: 42 })
          await wait(1200)
          return { coldBytes, warmBytes, appendReused: append.messageWindow?.reused, editReused: edit.messageWindow?.reused, sameNormalizedRow: same, denied, inactiveQueries: cached }
        },
        verifyPersistent: async () => {
          const { setStorageAccount } = await import('../apps/web/src/app/accountStorage')
          const { rememberedChatPosition } = await import('../apps/web/src/components/agent/panel/chatScrollMemory')
          setStorageAccount('benchmark@example.invalid')
          const position = rememberedChatPosition('persistence-test')
          setStorageAccount('different@example.invalid')
          return { position, otherAccount: rememberedChatPosition('persistence-test') }
        },
        metrics: () => ({
          ...metrics,
          queries: queryClient
            .getQueryCache()
            .getAll()
            .filter((q) => q.queryKey[2] === 'channel').length,
          threadQueries: queryClient.getQueryCache().getAll().filter(q => ['channel', 'task-window'].includes(String(q.queryKey[2]))).length,
          inactiveThreadQueries: queryClient.getQueryCache().getAll().filter(q => ['channel', 'task-window'].includes(String(q.queryKey[2])) && q.getObserversCount() === 0).length,
          nodes: document.getElementsByTagName('*').length,
          posts: panel.current?.querySelectorAll('[data-post-id],[data-message-id]').length ?? 0,
        }),
        scroller: () => {
          let el = panel.current?.querySelector('[data-post-id],[data-message-id]')
          while (el && el !== panel.current) {
            if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el
            el = el.parentElement
          }
          return panel.current?.querySelector('.overflow-y-auto,.overflow-auto')
        },
      },
    })
  }, [])
  const liveTask = revision
    ? {
        ...task,
        messages: [
          ...task.messages.slice(0, -1),
          {
            ...task.messages.at(-1),
            parts: [
              {
                type: 'text',
                text: text(parameters.taskMessages - 1) + ' x'.repeat(revision * 30),
              },
            ],
          },
        ],
      }
    : task
  return (
    <div className="flex h-screen bg-main text-main">
      <aside className="w-40 shrink-0 overflow-auto">
        {summaries.map((s) => (
          <button key={s.sessionId} className="block p-2" onClick={() => setId(s.sessionId)}>
            {s.title}
          </button>
        ))}
        <button onClick={() => setId('task')}>Task</button>
      </aside>
      <div
        ref={panel}
        data-active={id}
        className="min-h-0 min-w-0 flex flex-1 flex-col overflow-hidden"
      >
        {id === 'task' ? (
          <Conversation key={id} tab={historyTest ? { ...liveTask, historyBaseIndex: 600, historyWindowFull: true } : liveTask} teamId={team} visible={false} />
        ) : (
          <ChannelPane
            key={id}
            teamId={team}
            channelId={id}
            visible={false}
            user={user as any}
            dockOpen={false}
            onOpenSession={noop}
          />
        )}
      </div>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <ToastProvider>
        <CurrentUserContext value={user as any}>
          <Fixture />
        </CurrentUserContext>
      </ToastProvider>
    </ThemeProvider>
  </QueryClientProvider>,
)
