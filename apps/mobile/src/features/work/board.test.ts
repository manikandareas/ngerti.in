import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { snack } from '../../kit/snack'

import { columnsOf, firstColumn, moveCard } from './board'
import { stopGoal } from './goals'
import { put } from './ticket'

import type { BoardDetail } from './board'

const mockFetch = jest.fn<Promise<Response>, [string, RequestInit]>()

jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}))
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
const columnNow = () =>
  queryClient.getQueryData<BoardDetail>(keys.board('s', 'b'))?.cards[0]?.column_id
const card = () => columnsOf(detail, [])[0].cards[0]

const answers = (run_status: string | null) =>
  mockFetch.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ run_status }))))
const shown = jest.spyOn(snack, 'show')

beforeAll(() =>
  servers.add(
    { id: 's', origin: 'https://a', name: 's', user: { id: 'u', name: 'u' }, teamId: 't' },
    'nus_1',
  ),
)
beforeEach(() => {
  mockFetch.mockReset()
  queryClient.setQueryData(keys.board('s', 'b'), detail)
})
afterAll(() => queryClient.clear())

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

  await expect(moveCard(card(), 'doing')).resolves.toEqual({ run: 'queued' })
  expect(columnNow()).toBe('doing')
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

test('an undo moves the card as it is now', async () => {
  const before = card()

  queryClient.setQueryData(keys.board('s', 'b'), {
    ...detail,
    cards: [{ ...detail.cards[0], column_id: 'doing', revision: 5 }],
  })
  mockFetch.mockImplementation(() => Promise.resolve(new Response('{}')))

  await moveCard(before, 'todo')
  expect(JSON.parse(mockFetch.mock.calls[0][1].body as string)).toMatchObject({
    expected_revision: 5,
  })
})

test('stopping a Goal sends the revision it was read at', async () => {
  mockFetch.mockImplementation(() => Promise.resolve(new Response('{}')))

  await stopGoal({ id: 'g', sessionId: 'x', revision: 7 })
  const [url, init] = mockFetch.mock.calls[0]

  expect(url).toBe('https://a/agent/conversations/x/goals/g?teamId=t')
  expect(JSON.parse(init.body as string)).toEqual({ expected_revision: 7, state: 'stopped' })
})
