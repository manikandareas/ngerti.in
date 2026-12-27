import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native'
import { createElement } from 'react'

import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { snack } from '../../kit/snack'

import { columnsOf, firstColumn, moveCard, useBoard, useCardChat } from './board'
import { goalRows, pauseGoal, stopGoal } from './goals'
import { pause, runNow } from './routines'
import { put } from './ticket'

import type { BoardDetail } from './board'
import type { Goal } from '../../api/hooks'
import type { Decision } from '../deck/decisions'
import type { ReactNode } from 'react'

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>()

jest.mock('expo-router', () => ({ useIsFocused: () => true }))
jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}))
jest.mock('expo-crypto', () => ({ randomUUID: () => 'run-id' }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-network', () => ({
  addNetworkStateListener: () => ({ remove: () => undefined }),
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true }),
}))
jest.mock('expo-sqlite/kv-store', () => ({ getItemSync: () => null, setItemSync: () => undefined }))
jest.mock('expo-secure-store', () => ({
  setItemAsync: () => Promise.resolve(),
  getItemAsync: () => Promise.resolve('nus_1'),
  deleteItemAsync: () => Promise.resolve(),
}))

const detail: BoardDetail = {
  columns: [
    { id: 'doing', name: 'Doing', order: 2, auto_start: true },
    { id: 'todo', name: 'To do', order: 1, auto_start: false },
  ],
  cards: [
    {
      id: 'c',
      board_id: 'b',
      column_id: 'todo',
      key: 'A-1',
      title: 'One',
      revision: 4,
      is_done: false,
      run_status: null,
      assignee_agent_id: null,
      assignee_name: null,
      work_session_id: null,
    },
  ],
}
const boardKey = [...keys.board('s', 'b'), 't']
const savedCard = () => queryClient.getQueryData<BoardDetail>(boardKey)?.cards[0]
const columnNow = () => savedCard()?.column_id
const card = () => columnsOf(detail, [])[0].cards[0]

const json = (data: unknown) => Promise.resolve(new Response(JSON.stringify(data)))
const answers = (run_status: string | null) =>
  mockFetch.mockImplementation((_url, init) => {
    const { column_id } = JSON.parse(init.body as string) as { column_id: string }

    return json({ ...detail.cards[0], column_id, revision: 5, run_status })
  })
const shown = jest.spyOn(snack, 'show')
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: queryClient }, children)

beforeAll(() =>
  servers.add(
    { id: 's', origin: 'https://a', name: 's', user: { id: 'u', name: 'u' }, teamId: 't' },
    'nus_1',
  ),
)
beforeEach(() => {
  jest.useFakeTimers()
  mockFetch.mockReset()
  queryClient.setQueryData(boardKey, detail)
})
afterEach(async () => {
  await cleanup()
  queryClient.clear()
  snack.hide()
  jest.useRealTimers()
})

test('columns come in their order and say which one starts the Bot', () => {
  expect(columnsOf(detail, []).map(({ id, autoStart }) => [id, autoStart])).toEqual([
    ['todo', false],
    ['doing', true],
  ])
})

test('the Board opens where something waits or runs, else at the first card', () => {
  const [todo, doing] = columnsOf(detail, [])
  const busy = { ...doing, cards: [{ ...todo.cards[0], state: 'blocked' as const }] }

  expect(firstColumn([todo, busy])).toBe(1)
  expect(firstColumn([doing, todo])).toBe(1)
  expect(firstColumn([doing])).toBe(0)
})

test('a moved card goes there at once and returns to its column on a 409', async () => {
  let seen: string | undefined

  mockFetch.mockImplementation(() => {
    seen = columnNow()

    return Promise.resolve(
      new Response(JSON.stringify({ error: { code: 'board_card_changed' } }), { status: 409 }),
    )
  })

  await expect(moveCard(card(), 'doing')).resolves.toEqual({ failure: 'conflict' })
  expect(seen).toBe('doing')
  expect(columnNow()).toBe('todo')
  const [url, init] = mockFetch.mock.calls[0]

  expect(url).toBe('https://a/agent/boards/b/cards/c/move?teamId=t')
  expect(JSON.parse(init.body as string)).toEqual({ expected_revision: 4, column_id: 'doing' })
})

test('a move the server took stays, and says what the card does there', async () => {
  answers('queued')

  await expect(moveCard(card(), 'doing')).resolves.toEqual({ run: 'queued', revision: 5 })
  expect(savedCard()).toMatchObject({ column_id: 'doing', revision: 5, run_status: 'queued' })
})

test('a move is undone only where that starts and hides nothing', async () => {
  const [todo, doing] = columnsOf(detail, [])
  const mine = { ...card(), bot: { id: 'b', name: 'Aria' } }
  const said = async (...move: Parameters<typeof put>) => {
    await put(...move)
    const [{ text, undo }] = shown.mock.lastCall!

    return [text, undo !== undefined]
  }

  answers('queued')
  await expect(said(mine, doing, todo)).resolves.toEqual(['Aria starts working on it', false])
  answers('waiting_deps')
  await expect(said(mine, doing, todo)).resolves.toEqual(['Moved to Doing', false])
  answers(null)
  await expect(said(mine, todo, doing)).resolves.toEqual(['Moved to To do', false])
  await expect(said(mine, todo, { ...doing, autoStart: false })).resolves.toEqual([
    'Moved to To do',
    true,
  ])
  // It ran before the move, so the move started nothing.
  answers('running')
  await expect(said({ ...mine, state: 'running' }, doing, todo)).resolves.toEqual([
    'Moved to Doing',
    true,
  ])
})

test('holding an old card cannot overwrite a newer revision', async () => {
  const before = card()

  queryClient.setQueryData(boardKey, {
    ...detail,
    cards: [{ ...detail.cards[0], column_id: 'doing', revision: 5 }],
  })
  mockFetch.mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ error: { code: 'board_card_changed' } }), { status: 409 }),
    ),
  )

  await expect(moveCard(before, 'todo')).resolves.toEqual({ failure: 'conflict' })
  expect(JSON.parse(mockFetch.mock.calls[0][1].body as string)).toMatchObject({
    expected_revision: 4,
  })
  expect(savedCard()).toMatchObject({ column_id: 'doing', revision: 5 })
})

test('a late rollback preserves a concurrent change on the Board', async () => {
  mockFetch.mockImplementation(() => {
    queryClient.setQueryData(boardKey, {
      ...detail,
      cards: [{ ...detail.cards[0], column_id: 'review', revision: 6 }],
    })

    return Promise.resolve(
      new Response(JSON.stringify({ error: { code: 'board_card_changed' } }), { status: 409 }),
    )
  })

  await moveCard(card(), 'doing')
  expect(savedCard()).toMatchObject({ column_id: 'review', revision: 6 })
})

test('Undo submits the saved revision even when another device has since moved the card', async () => {
  const [todo, doing] = columnsOf(detail, [])

  answers(null)
  await put(card(), doing, todo)
  queryClient.setQueryData(boardKey, {
    ...detail,
    cards: [{ ...detail.cards[0], column_id: 'review', revision: 6 }],
  })
  shown.mock.lastCall?.[0].undo?.()
  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2))
  expect(JSON.parse(mockFetch.mock.calls[1][1].body as string)).toEqual({
    expected_revision: 5,
    column_id: 'todo',
  })
  expect(savedCard()).toMatchObject({ column_id: 'review', revision: 6 })
})

const activeBoard = '3e1efc55-1902-4bde-a97b-e4b237340fff'

test.each([
  ['team', 'VIEWER', false],
  ['team', 'EDITOR', true],
  ['private', 'VIEWER', true],
] as const)(
  'a %s board checks the %s role and replaces an outdated selection',
  async (visibility, role, canMove) => {
    queryClient.setQueryData(keys.boards('s', 't'), [{ id: 'bd1', is_default: true }])
    queryClient.setQueryData(keys.conversations('s', 't'), [])
    mockFetch.mockImplementation((url) => {
      if (url === 'https://a/agent/boards?teamId=t')
        return json({
          boards: [{ id: activeBoard, visibility, owner_id: 'u', is_default: true }],
        })

      return json({ ...detail, members: [{ id: 'u', role }] })
    })

    const { result } = await renderHook(() => useBoard('bd1'), { wrapper })

    await waitFor(() => expect(result.current.board).toBe(activeBoard))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.canMove).toBe(canMove)
    expect(mockFetch.mock.calls.map(([url]) => url)).toEqual([
      'https://a/agent/boards?teamId=t',
      `https://a/agent/boards/${activeBoard}?teamId=t`,
    ])
  },
)

test.each([true, false])(
  'the ticket checks work session access (%s) only when opened',
  async (allowed) => {
    const item = { ...card(), chat: 'work' }

    mockFetch.mockImplementation(() =>
      json({ card: { work_session_id: 'work', can_open_work_session: allowed } }),
    )
    const { result, rerender } = await renderHook(
      (open: boolean) => useCardChat(open ? item : undefined),
      { wrapper, initialProps: false },
    )

    expect(mockFetch).not.toHaveBeenCalled()
    await rerender(true)
    await act(() => jest.advanceTimersByTimeAsync(1))
    expect(mockFetch.mock.calls[0]?.[0]).toBe('https://a/agent/boards/b/cards/c?teamId=t')
    expect(result.current).toBe(allowed ? 'work' : undefined)
  },
)

test('stopping a Goal sends the revision it was read at', async () => {
  mockFetch.mockImplementation(() => Promise.resolve(new Response('{}')))

  await stopGoal({ id: 'g', sessionId: 'x', revision: 7 })
  const [url, init] = mockFetch.mock.calls[0]

  expect(url).toBe('https://a/agent/conversations/x/goals/g?teamId=t')
  expect(JSON.parse(init.body as string)).toEqual({ expected_revision: 7, state: 'stopped' })
})

const goal: Goal = {
  id: 'g',
  sessionId: 'group',
  title: 'Status',
  objective: '',
  progress: '',
  state: 'active',
  workState: 'blocked',
  nextRunAt: null,
  revision: 7,
  updatedAt: '2026-12-26T01:00:00Z',
}

test('only a measured goal gets a progress meter', () => {
  const rows = goalRows(
    ['128 dari 200 pelanggan', '128 pesanan', '1 of 0', '3 of 2'].map((progress) => ({
      ...goal,
      progress,
    })),
    [],
    [],
  )

  expect(rows.map((row) => row.fraction)).toEqual([0.64, undefined, undefined, undefined])
})

test('a group Goal does not open the same coordinator’s question for another channel', () => {
  const question = (channelId: string) =>
    ({ key: channelId, sessionId: 'bot', request: { channelId } }) as Decision
  const [row] = goalRows(
    [{ ...goal, coordinatorId: 'bot' }],
    [],
    [question('other'), question('group')],
  )

  expect(row.decisionKey).toBe('group')
})

test('the confirmed Goal state is saved before refreshing and keeps its conversation', async () => {
  queryClient.setQueryData(keys.goals('s', 't'), [goal])
  // The PATCH response is goalView, unlike the listing it has no sessionId.
  const { sessionId: _session, ...view } = goal

  mockFetch.mockImplementation(() => json({ ...view, state: 'paused', revision: 8 }))
  await pauseGoal(goal)
  expect(queryClient.getQueryData(keys.goals('s', 't'))).toMatchObject([
    { id: 'g', sessionId: 'group', state: 'paused', revision: 8 },
  ])
})

test('pausing keeps permissions from the listing and the confirmed state, run now carries a request id', async () => {
  const row = { id: 'r', enabled: true, canManage: true, updatedAt: '2026-12-25T01:00:00Z' }

  queryClient.setQueryData(keys.routines('s', 't'), [row])
  mockFetch.mockImplementationOnce(() =>
    json({ id: 'r', enabled: false, updatedAt: '2026-12-26T01:00:00Z' }),
  )
  await pause('r', true)
  expect(queryClient.getQueryData(keys.routines('s', 't'))).toMatchObject([
    { id: 'r', canManage: true, enabled: false, nextRunAt: null },
  ])
  mockFetch.mockImplementationOnce(() => json({ ok: true, fired: 'Test' }))
  await runNow('r')
  expect(
    mockFetch.mock.calls.map(([url, init]) => [
      url,
      init.method,
      JSON.parse(init.body as string) as unknown,
    ]),
  ).toEqual([
    ['https://a/teams/t/agent-triggers/r', 'PATCH', { enabled: false }],
    ['https://a/teams/t/agent-triggers/r/test-fire', 'POST', { requestId: 'run-id' }],
  ])
})

test('a delayed action cannot be sent to another workspace after switching', async () => {
  const scope = { ...servers.active()!, teamId: 'other' }

  await pause('r', true, scope)
  await runNow('r', scope)
  await pauseGoal({ ...goal, scope })
  await moveCard({ ...card(), scope }, 'doing')
  expect(mockFetch).not.toHaveBeenCalled()
})
