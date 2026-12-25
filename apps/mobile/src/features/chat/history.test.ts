import { renderHook } from '@testing-library/react-native'

import { NONE, joinOlder, joinWindow, useHistory } from './history'

import type { Detail } from './read'

jest.mock('../../api/hooks', () => ({ useSession: () => undefined }))
jest.mock('../../api/queries', () => ({}))

const message = (id: number, text = `Pesan ${String(id)}`) => ({
  id: `m${String(id)}`,
  role: 'user' as const,
  parts: [{ type: 'text', text }],
})
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => message(from + i))
const detail = (from: number, to: number, more: Partial<Detail> = {}) =>
  ({ sessionId: 'c', messages: range(from, to), messagesFirstIndex: from, ...more }) as Detail
const ids = ({ messages }: { messages: { id: string }[] }) => messages.map(({ id }) => id)

test('what slides out of the window stays, once and in order', () => {
  const opened = joinWindow(NONE, detail(100, 159))
  const older = joinOlder(opened, 100, { messages: range(40, 99), firstIndex: 40 })
  const live = joinWindow(older, detail(130, 189))

  expect(ids(live)).toEqual(range(40, 189).map(({ id }) => id))
  expect(live.from).toBe(40)
  expect(live.messages[0]).toBe(older.messages[0])
  // The same message, read again, is the same object.
  expect(live.messages[95]).toBe(older.messages[95])
})

test('a page that overlaps adds only what is missing', () => {
  const opened = joinWindow(NONE, detail(10, 12))
  const older = joinOlder(opened, 10, { messages: range(8, 11), firstIndex: 8 })

  expect(ids(older)).toEqual(['m8', 'm9', 'm10', 'm11', 'm12'])
  // A page for a list that has begun anew meanwhile.
  expect(joinOlder(older, 10, { messages: range(1, 9), firstIndex: 1 })).toBe(older)
})

test('a window that does not meet the old one replaces it, so no hole is shown', () => {
  const opened = joinWindow(NONE, detail(1, 60))

  expect(joinWindow(opened, detail(200, 259))).toMatchObject({ from: 200 })
  expect(ids(joinWindow(opened, detail(200, 259)))).toHaveLength(60)
})

test('an edited message changes alone, and a post that still waits for its computer is there', () => {
  const opened = joinWindow(NONE, detail(1, 3))
  const next = detail(1, 3, { pendingPosts: [message(3), message(4)] })

  next.messages[1] = message(2, 'Diubah')
  const live = joinWindow(opened, next)

  expect(ids(live)).toEqual(['m1', 'm2', 'm3', 'm4'])
  expect(live.messages[0]).toBe(opened.messages[0])
  expect(live.messages[1]).toMatchObject({ parts: [{ text: 'Diubah' }] })
})

test('another conversation starts empty', () => {
  const other = joinWindow(joinWindow(NONE, detail(1, 3)), { ...detail(3, 4), sessionId: 'd' })

  expect(ids(other)).toEqual(['m3', 'm4'])
})

test('new messages are there in the same pass as the read that brought them', async () => {
  const passes: number[] = []
  const { rerender } = await renderHook(
    ({ window }: { window: Detail }) => {
      // The unread ones are counted once, in the first pass that has the new read.
      passes.push(useHistory('c', window).messages.length)
    },
    { initialProps: { window: detail(1, 2) } },
  )

  expect(passes[0]).toBe(2)
  passes.length = 0
  await rerender({ window: detail(1, 6) })
  expect(passes[0]).toBe(6)
})
