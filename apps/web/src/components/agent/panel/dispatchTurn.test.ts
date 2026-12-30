import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { before, mock, test } from 'node:test'

import { queryClient } from '../../../lib/query/client.ts'
import { inboxCount } from '../../../views/inbox/inboxItems.ts'

import { failedUploads, removeFailedUpload, uploadScope } from './codeUploadRetries.ts'

import type { DispatchTurnCtx } from './dispatchTurn.ts'
import type { Message, Tab } from './model'
import type { AgentConversation } from '../../../api/agent-types'
import type { WindowAgentApi } from '../../../api/window-agent'

type SyncArgs = Parameters<WindowAgentApi['agentSyncConversationTranscript']>[0]
type StartArgs = Parameters<WindowAgentApi['agentStart']>[0]

let runDispatchTurn: typeof import('./dispatchTurn.ts').runDispatchTurn
let inbox: typeof import('../../../views/inbox/useInbox.ts')
const calls: (['sync', SyncArgs] | ['start', StartArgs])[] = []
let failImport = false
// The agent turn's start answers in its own time, or fails.
let startGate: Promise<void> = Promise.resolve()
// Holds the import open until a test lets it finish.
let importGate: Promise<void> | null = null
const toasts: string[] = []

before(async () => {
  mock.module('../../../architecture/activeDiagram.ts', {
    namedExports: { getActiveDiagramId: () => null },
  })
  mock.module('../../../lib/analytics.ts', {
    namedExports: { track: () => {}, trackError: () => {} },
  })
  mock.module('../../ui/toast.ts', {
    namedExports: {
      toast: {
        apiError: (title: string) => toasts.push(title),
        error: () => {},
        info: (title: string) => toasts.push(title),
      },
    },
  })
  mock.module('./attachments.ts', {
    namedExports: {
      makeAttachmentTurn: (text: string) => ({
        messageId: text,
        optimisticPart: () => null,
        buildUserMsg: (): Message => ({ id: text, role: 'user', parts: [{ type: 'text', text }] }),
        runUpload: () =>
          text === 'attachment failed'
            ? Promise.reject(new Error('fixture upload'))
            : Promise.resolve(null),
      }),
    },
  })
  mock.module('./clientTools.ts', {
    namedExports: {
      finalizeIncompleteTools: (messages: Message[]) => messages,
      supersedePendingApprovals: (messages: Message[]) => messages,
    },
  })
  mock.module('./queuedAutoSend.ts', {
    namedExports: {
      rememberDispatchedDraft: () => {},
      rememberSideSend: () => {},
      showQueued: (tab: unknown) => tab,
      withoutQueued: (tab: unknown) => tab,
    },
  })
  mock.module('./stall.ts', {
    namedExports: { INTERRUPTED_TOOL_MESSAGE: 'interrupted', newAgentStreamId: randomUUID },
  })
  mock.module('./textUtils.ts', { namedExports: { getAgentLocale: () => 'en-US' } })
  mock.module('./toUiMessages.ts', {
    namedExports: {
      toUiMessages: (messages: Message[]) => messages,
      toPersistedMessages: (messages: Message[]) => messages,
    },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      // i18n subscribes to locale changes in other windows on import.
      addEventListener: () => {},
      api: {
        agentSyncConversationTranscript: (args: SyncArgs) => {
          calls.push(['sync', args])

          return (importGate ?? Promise.resolve()).then(() => {
            if (failImport) throw new Error('import failed')
          })
        },
        agentStart: (args: StartArgs) => {
          calls.push(['start', args])

          return startGate
        },
      },
    },
  })
  ;({ runDispatchTurn } = await import('./dispatchTurn.ts'))
  inbox = await import('../../../views/inbox/useInbox.ts')
})

// The listing the badge last read, and the count it shows with this device's answers.
let listing: AgentConversation[] = []
const publish = (conversations: AgentConversation[]) => {
  listing = conversations
  inbox.settleAnswers(conversations)
}
const count = () => inboxCount(listing, inbox.answeredOnDevice())

const history: Message[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'first' }] },
  { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'reply' }] },
]

function context(tab: Partial<Tab>) {
  let tabs = [{ id: 'tab', sessionId: 'fork', title: 'Fork', messages: history, ...tab } as Tab]
  const synced: Tab[] = []
  const ctx = {
    currentUser: null,
    credentialAccessRef: { current: new Map() },
    kubeContextRef: { current: null },
    sendableCredentialAccess: (access: unknown) => access,
    setTabs: (update: Tab[] | ((prev: Tab[]) => Tab[])) => {
      tabs = typeof update === 'function' ? update(tabs) : update
    },
    stoppedRunIdsRef: { current: new Set() },
    syncTranscriptNow: (next: Tab) => {
      synced.push(next)
    },
    tabsRef: {
      get current() {
        return tabs
      },
    },
    teamId: 'team',
    uploadingTabsRef: { current: new Set() },
    urlRef: { current: undefined },
  } as unknown as DispatchTurnCtx

  return { ctx, synced, tabs: () => tabs }
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

test('a follow-up leaves the live reply out of the stored prefix and keeps it on screen', async () => {
  calls.length = 0
  const state = context({ streaming: true, streamId: 'a1', flowWork: true })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()
  const start = calls.find(([kind]) => kind === 'start')?.[1] as StartArgs

  assert.deepEqual(
    start.messages.map((message) => message.id),
    ['u1', 'follow-up'],
  )
  assert.deepEqual(state.tabs()[0].messages, history)
})

test('a failed Code transfer stays retryable only on its Task and does not enter later turns', async () => {
  calls.length = 0
  const state = context({
    runtimeId: 'computer',
    workspace: {
      kind: 'folder',
      path: '/repo',
      runtimeId: 'computer',
      projectId: 'project',
      state: 'ready',
    },
  })
  const key = uploadScope('team', state.tabs()[0])
  const mentions = [{ id: 'member', displayName: 'Pat' }]

  await runDispatchTurn(state.ctx, 'tab', 'attachment failed', ['local/path'], undefined, mentions)
  const tab = state.tabs()[0]

  assert.equal(calls.length, 0)
  assert.deepEqual(tab.messages, history)
  assert.equal(state.ctx.uploadingTabsRef.current.has('tab'), false)
  const retry = failedUploads(key)?.[0]

  assert.ok(retry)
  assert.deepEqual(
    [retry.text, retry.filePaths, retry.mentions, retry.mode],
    ['attachment failed', ['local/path'], mentions, 'queue'],
  )
  assert.equal(failedUploads(uploadScope('other', tab)), undefined)
  assert.equal(failedUploads(uploadScope('team', { ...tab, sessionId: 'different' })), undefined)
  await runDispatchTurn(state.ctx, 'tab', 'send without the attachment', [])
  await settle()
  const request = calls.find(([kind]) => kind === 'start')?.[1] as StartArgs

  assert.deepEqual(
    request.messages.map((item) => item.id),
    ['u1', 'a1', 'send without the attachment'],
  )
  assert.equal(removeFailedUpload(key, retry), true)
  assert.equal(removeFailedUpload(key, retry), false)
  assert.equal(failedUploads(key), undefined)
  toasts.length = 0
})

test('failed project preparation retries the saved user message without appending another', async () => {
  calls.length = 0
  const state = context({
    messages: [history[0]],
    workspace: {
      kind: 'folder',
      path: '/repo',
      runtimeId: 'runtime',
      projectId: 'project',
      state: 'failed',
    },
  })

  await runDispatchTurn(state.ctx, 'tab', '', [], undefined, undefined, 'u1')
  await settle()
  assert.equal(state.tabs()[0].messages.length, 1)
  const start = calls.find(([kind]) => kind === 'start')?.[1] as StartArgs

  assert.deepEqual(
    start.messages.map((message) => message.id),
    ['u1'],
  )
})

test("a fork's first send stores the copied turns as an import before starting", async () => {
  calls.length = 0
  failImport = false
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()

  // A regular sync would race the import and store the new message unattributed.
  assert.equal(state.synced.length, 0)

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync', 'start'],
  )
  const [, sync] = calls[0] as ['sync', SyncArgs]

  assert.equal(sync.import, true)
  assert.equal(sync.sessionId, 'fork')
  assert.deepEqual(
    sync.messages.map((m) => m.id),
    ['u1', 'a1'],
  )
  assert.deepEqual(
    (calls[1][1] as StartArgs).messages.map((m) => m.id),
    ['u1', 'a1', 'follow-up'],
  )
})

test('a saved chat sends without an import', async () => {
  calls.length = 0
  failImport = false
  const state = context({ unsaved: false })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()

  assert.equal(state.synced.length, 1)

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['start'],
  )
  assert.equal((calls[0][1] as StartArgs).decisionReplyTo, undefined)
})

test('an explicit answer carries the question id to the agent turn', async () => {
  calls.length = 0
  failImport = false
  const state = context({ unsaved: false })

  state.ctx.decisionReplyTo = 'question-7'
  await runDispatchTurn(state.ctx, 'tab', 'use the existing component', [])
  await settle()

  assert.equal((calls[0][1] as StartArgs).decisionReplyTo, 'question-7')
  assert.equal((calls[0][1] as StartArgs).sessionId, 'fork')
})

test('an answer leaves the Inbox badge as it is sent, and comes back if the send fails', async () => {
  const request = { id: 'q', category: 'approval', question: '?', askedAt: '', status: 'open' }
  const waiting = {
    sessionId: 'fork',
    isOwner: true,
    inputRequests: [request],
  } as AgentConversation

  // The failing send first, so later tests start with a gate that opens.
  for (const fails of [true, false]) {
    const gate = Promise.withResolvers<undefined>()

    startGate = gate.promise
    publish([waiting])
    const state = context({ unsaved: false })

    state.ctx.decisionReplyTo = 'q'
    await runDispatchTurn(state.ctx, 'tab', 'Started the download', [])
    await settle()
    assert.equal(count(), 0, 'gone before the server answers')
    if (fails) gate.reject(new Error('offline'))
    else gate.resolve(undefined)
    await settle()
    assert.equal(count(), fails ? 1 : 0)
    publish([waiting])
    assert.equal(count(), fails ? 1 : 0, 'a listing from before the answer')
  }
})

test('an answer to a busy agent leaves the badge at once, without a toast', async () => {
  const request = {
    id: 'busy-q',
    category: 'preference',
    question: '?',
    askedAt: '',
    status: 'open',
  }

  toasts.length = 0
  startGate = Promise.resolve()
  publish([{ sessionId: 'fork', isOwner: true, inputRequests: [request] } as AgentConversation])
  const state = context({
    unsaved: false,
    runtimeState: { state: 'active', schemaVersion: 2, actions: { send: true, steer: true } },
  } as Partial<Tab>)

  state.ctx.decisionReplyTo = 'busy-q'
  await runDispatchTurn(state.ctx, 'tab', 'Keep it public', [])
  await settle()
  assert.equal(count(), 0)
  assert.deepEqual(toasts, [])
  // The server holds the question for the queued answer, so its listing agrees.
  publish([{ sessionId: 'fork' } as AgentConversation])
  assert.equal(count(), 0)
})

test('a failed import does not start the turn and surfaces the error', async () => {
  calls.length = 0
  failImport = true
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'follow-up', [])
  await settle()

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync'],
  )
  assert.equal(state.tabs()[0].streaming, false)
  assert.equal(state.tabs()[0].error, 'import failed')
  // Still a fork the server hasn't stored, so the next send imports again.
  assert.equal(state.tabs()[0].unsaved, true)

  failImport = false
  await runDispatchTurn(state.ctx, 'tab', 'again', [])
  await settle()

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync', 'sync', 'start'],
  )
  assert.equal(state.tabs()[0].unsaved, false)
})

test("a send during a fork's import goes after its first turn, without a second import", async () => {
  calls.length = 0
  failImport = false
  let finishImport = () => {}

  importGate = new Promise((resolve) => {
    finishImport = () => resolve()
  })
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'first prompt', [])
  await runDispatchTurn(state.ctx, 'tab', 'second prompt', [])
  await settle()
  // One import, and nothing starts before it lands.
  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync'],
  )

  finishImport()
  importGate = null
  await settle()
  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync', 'start', 'start'],
  )
  // The first prompt gets its own turn first; the second follows it, never as history.
  assert.deepEqual(
    calls.slice(1).map(([, args]) => (args as StartArgs).messages.map((m) => m.id)),
    [
      ['u1', 'a1', 'first prompt'],
      ['u1', 'a1', 'first prompt', 'second prompt'],
    ],
  )
})

test("a send during a fork's failed import is not sent with the first prompt as history", async () => {
  calls.length = 0
  failImport = true
  let finishImport = () => {}

  importGate = new Promise((resolve) => {
    finishImport = () => resolve()
  })
  const state = context({ unsaved: true })

  await runDispatchTurn(state.ctx, 'tab', 'first prompt', [])
  await runDispatchTurn(state.ctx, 'tab', 'second prompt', [])
  finishImport()
  importGate = null
  await settle()

  assert.deepEqual(
    calls.map(([kind]) => kind),
    ['sync'],
  )
  assert.equal(state.tabs()[0].error, 'import failed')
  assert.equal(state.tabs()[0].unsaved, true)
})

test('a follow-up on the plan carries its terms; project work and other accounts do not', async () => {
  queryClient.setQueryData(['cloud', 'team', 'user', 'summary'], {
    revision: 2,
    offer: { connectionId: 'plan', version: 'v1' },
  })
  const offers: StartArgs['managedOffer'][] = []

  startGate = Promise.resolve()

  for (const tab of [
    { providerConnectionId: 'plan' },
    { providerConnectionId: 'own-key' },
    { providerConnectionId: 'plan', workspace: { kind: 'folder', path: '/p', projectId: 'p' } },
  ] as Partial<Tab>[]) {
    calls.length = 0
    await runDispatchTurn(context(tab).ctx, 'tab', 'next', [])
    await settle()
    const start = calls.find(([kind]) => kind === 'start')?.[1] as StartArgs

    offers.push(start.managedOffer)
  }
  queryClient.clear()

  assert.deepEqual(offers, [
    { connectionId: 'plan', revision: 2, version: 'v1' },
    undefined,
    undefined,
  ])
})
