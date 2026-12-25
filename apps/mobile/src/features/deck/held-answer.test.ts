import { createHeldAnswer } from './held-answer'

beforeEach(() => {
  jest.useFakeTimers()
})

test('an answer waits 3.6 s, can be undone, and leaves early when it must', async () => {
  const send = jest.fn(() => Promise.resolve())
  const held = createHeldAnswer(send)
  const answer = { key: 'permission:w', decision: 'approved' } as never

  held.hold(answer, undefined)
  expect(held.undo('permission:w')).toBe(true)
  await jest.advanceTimersByTimeAsync(5_000)
  expect(send).not.toHaveBeenCalled()

  held.hold(answer, undefined)
  await jest.advanceTimersByTimeAsync(3_599)
  expect(send).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(1)
  expect(send).toHaveBeenCalledTimes(1)
  expect(held.undo('permission:w')).toBe(false)

  held.hold(answer, Date.now() + 10_000)
  expect(send).toHaveBeenCalledTimes(2)
  held.hold(answer, undefined)
  await held.flush()
  expect(send).toHaveBeenCalledTimes(3)
})

test('answering again replaces the held answer and starts its time over', async () => {
  const send = jest.fn(() => Promise.resolve())
  const held = createHeldAnswer(send)
  const [first, second] = [
    { key: 'k', n: 1 },
    { key: 'k', n: 2 },
  ] as never[]

  held.hold(first, undefined)
  await jest.advanceTimersByTimeAsync(2_000)
  held.hold(second, undefined)
  await jest.advanceTimersByTimeAsync(3_599)
  expect(send).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(5_000)
  expect(send.mock.calls).toEqual([[second]])
})
