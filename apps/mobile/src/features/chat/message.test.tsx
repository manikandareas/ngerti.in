import { renderHook } from '@testing-library/react-native'

import { useArrival } from './message'

import type { Post } from './types'

jest.mock('./bubble', () => ({ Bubble: () => null }))
jest.mock('./live', () => ({ useReply: () => undefined }))

const post = (id: string, at: number): Post => ({
  id,
  at,
  role: 'assistant',
  mine: false,
  parts: [{ type: 'text', text: id }],
})

test('only a new message arriving at the visible bottom can animate', async () => {
  const future = Date.now() + 1000
  const { result, rerender } = await renderHook(
    ({ tail, visible }: { tail: Post; visible: boolean }) => useArrival(tail, true, visible),
    { initialProps: { tail: post('initial', future), visible: true } },
  )

  expect(result.current).toBeUndefined()
  await rerender({ tail: post('history', 1), visible: true })
  expect(result.current).toBeUndefined()
  await rerender({ tail: post('away', future), visible: false })
  await rerender({ tail: post('away', future), visible: true })
  expect(result.current).toBeUndefined()
  await rerender({ tail: post('new', future), visible: true })
  expect(result.current).toBe('new')
  await rerender({ tail: post('new', future), visible: false })
  await rerender({ tail: post('new', future), visible: true })
  expect(result.current).toBeUndefined()
})
