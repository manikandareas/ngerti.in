import { expect, mock, test } from 'bun:test'

let moveCalls = 0
let sentRevision: unknown
let checks = 0
let notice: string | undefined
let preview: () => Promise<{ canGrant: boolean; losing: unknown[] }> = async () => ({
  canGrant: false,
  losing: [],
})
let errors = 0
const slots: unknown[] = []
let cursor = 0
const runtime = {
  id: 'next',
  label: 'Next runtime',
  provider: 'codex',
  kind: 'local',
  status: 'active',
}
const managed = { ...runtime, id: 'managed', label: 'Managed runtime', kind: 'managed' }

mock.module('react', () => ({
  useMemo: (fn: () => unknown) => fn(),
  useCallback: (fn: unknown) => fn,
  useRef: (value: unknown) => {
    const i = cursor++

    slots[i] ??= { current: value }

    return slots[i]
  },
  useState: (value: unknown) => {
    const i = cursor++

    if (!(i in slots)) slots[i] = value

    return [
      slots[i],
      (next: unknown) => {
        slots[i] = next
      },
    ]
  },
}))
mock.module('../../../api', () => ({
  api: {
    agentMoveConversationRuntime: async (...args: unknown[]) => {
      sentRevision = args[5]
      moveCalls++

      return { runtimeId: 'next', runtimeLabel: 'Next runtime', agentRuntime: 'codex' }
    },
    agentGetConversation: async () => ({}),
    agentCheckConversationMove: async () => {
      checks++

      return preview()
    },
  },
}))
mock.module('../../../hooks/useProviderConnections', () => ({
  useProviderConnections: () => ({ data: undefined, isFetching: false }),
}))
mock.module('../../../api/errors', () => ({ decideErrorToast: () => ({ action: 'show' }) }))
mock.module('../../../i18n/index.ts', () => ({
  t: (text: string, params?: { name: string }) =>
    params ? text.replace('{name}', params.name) : text,
}))
mock.module('../../../lib/agentAvatarChoices.ts', () => ({ agentAvatarPick: () => undefined }))
mock.module('../../../lib/localAgentSharing', () => ({
  localAgentMoveWarning: () => {},
  moveNotice: () => notice,
}))
mock.module('../../ui/toast', () => ({
  toast: {
    error: () => {},
    apiError: () => {
      errors++
    },
  },
}))

const { useSessionRuntimeControl } = await import('./conversationRuntimeControl')
const patches: unknown[] = []
const base = {
  teamId: 'team',
  currentUser: { id: 'owner' },
  isTeamAdmin: false,
  runtimeInstances: [runtime, managed],
  runtimeInstancesLoading: false,
  runtimeInstancesError: null,
  runtimeQuotas: new Map(),
  refreshHistory: async () => {},
  update: (patch: unknown) => patches.push(patch),
  activeTab: {
    id: 'bot-task',
    sessionId: 'bot-task',
    runtimeId: 'old',
    agentRuntime: 'codex',
    foreign: false,
  },
}

function render(overrides = {}) {
  cursor = 0

  // eslint-disable-next-line react-hooks/rules-of-hooks -- Minimal hook harness preserves state between renders.
  return useSessionRuntimeControl({ ...base, ...overrides } as never)
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('Bot and Task runtime controls preserve access, confirmation, and move deduplication', async () => {
  globalThis.window = new EventTarget() as never
  expect(render({ activeTab: null })).toBeUndefined()
  expect(render({ activeTab: { ...base.activeTab, readOnly: true } })).toBeUndefined()
  expect(render({ activeTab: { ...base.activeTab, streaming: true } })?.selectDisabled).toBe(true)
  // Only the owner can move a conversation, whoever else manages it.
  for (const canManage of [false, true])
    expect(
      render({ activeTab: { ...base.activeTab, foreign: true, canManage } })?.onSelect,
    ).toBeUndefined()

  notice = 'This moves the task to another computer'
  render()?.onSelect?.('next')
  await settle()
  expect(checks).toBe(1)
  expect(moveCalls).toBe(0)
  const confirmation = render()?.confirm

  expect(confirmation?.description).toBe(notice)
  confirmation?.onConfirm()
  confirmation?.onConfirm()
  await settle()
  expect(moveCalls).toBe(1)
  expect(patches).toContainEqual(
    expect.objectContaining({ runtimeId: 'next', agentRuntime: 'codex' }),
  )
})

test('a failed access preview holds the move and a superseded preview cannot replace the destination', async () => {
  const previousMoves = moveCalls

  notice = undefined
  preview = async () => {
    throw new Error('offline')
  }
  render()?.onSelect?.('next')
  await settle()
  expect(errors).toBe(1)
  expect(moveCalls).toBe(previousMoves)
  expect(render()?.confirm).toBeUndefined()

  notice = 'Check destination access'
  let first!: (value: { canGrant: boolean; losing: unknown[] }) => void

  preview = () =>
    new Promise((resolve) => {
      first = resolve
    })
  render()?.onSelect?.('next')
  preview = async () => ({ canGrant: false, losing: [] })
  render()?.onSelect?.('managed')
  await settle()
  first({ canGrant: false, losing: [] })
  await settle()
  expect(render()?.confirm?.title).toBe('Move to Managed runtime?')
  expect(render()?.confirm?.description).toBe('Check destination access')
  expect(
    render({ activeTab: { ...base.activeTab, sessionId: 'another-task' } })?.confirm,
  ).toBeUndefined()
  expect(moveCalls).toBe(previousMoves)
})

test('review shows the payer and computer, cancellation keeps the current session, confirmation sends the reviewed revision', async () => {
  const before = moveCalls

  notice = undefined
  const revision = 'a'.repeat(64)

  preview = async () => ({
    canGrant: false,
    losing: [],
    impact: {
      revision,
      from: 'Old',
      to: 'New',
      computer: 'Laptop',
      account: 'Research',
      billing: 'org',
    },
  })
  render()?.onSelect?.('next')
  await settle()
  const confirm = render()?.confirm

  expect(moveCalls).toBe(before)
  expect(confirm?.description).toContain('Old → New')
  expect(confirm?.description).toContain('Team API key · Research · Laptop')
  expect(confirm?.description).toContain('Files stay')
  confirm?.onCancel()
  expect(moveCalls).toBe(before)
  render()?.onSelect?.('next')
  await settle()
  render()?.confirm?.onConfirm()
  await settle()
  expect(moveCalls).toBe(before + 1)
  expect(sentRevision).toBe(revision)
})
