import { createFrames } from './session'

const frame = (value: object) => JSON.stringify(value)

test('replayed output is confirmed but not shown twice', () => {
  const frames = createFrames(4)
  const ack = (sequence: number) => frame({ type: 'ack', sequence })

  expect(frames.read(frame({ type: 'data', sequence: 4, data: 'YQ==' }))).toEqual({ reply: ack(4) })
  expect(frames.read(frame({ type: 'data', sequence: 5, data: 'Yg==' }))).toEqual({
    event: { type: 'output', base64: 'Yg==' },
    reply: ack(5),
  })
  expect(frames.sequence).toBe(5)
})

test('every ending says why', () => {
  const frames = createFrames()

  expect(frames.read(frame({ type: 'exit', code: 1 })).event).toEqual({
    type: 'ended',
    reason: 'exit',
    code: 1,
  })
  expect(frames.read(frame({ type: 'expired' })).event).toEqual({
    type: 'ended',
    reason: 'expired',
  })
  expect(frames.read(frame({ type: 'busy' })).event).toEqual({ type: 'ended', reason: 'busy' })
  expect(frames.read(frame({ type: 'new-thing' }))).toEqual({})
})
