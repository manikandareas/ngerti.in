import { sseEvents } from './sse'

const stream = (...chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })

test('events survive any split, even inside an emoji', async () => {
  const bytes = new TextEncoder().encode(
    ': beat\n\ndata: {"t":"halo 🙂"}\n\ndata: [DONE]\n\ndata: {"t":2}\r\n\r\n',
  )

  for (let cut = 1; cut < bytes.length; cut++) {
    const seen: unknown[] = []

    for await (const event of sseEvents(stream(bytes.slice(0, cut), bytes.slice(cut))))
      seen.push(event)
    expect(seen).toEqual([{ t: 'halo 🙂' }, { t: 2 }])
  }
})

test('a comment is not an event but it counts as bytes', async () => {
  const onBytes = jest.fn()
  const events = sseEvents(stream(new TextEncoder().encode(': beat\n\n')), onBytes)

  expect((await events.next()).done).toBe(true)
  expect(onBytes).toHaveBeenCalledTimes(1)
})

test('leaving the loop ends the request', async () => {
  const cancel = jest.fn()
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode('data: 1\n\n')),
    cancel,
  })

  for await (const event of sseEvents(body)) {
    expect(event).toBe(1)
    break
  }
  expect(cancel).toHaveBeenCalledTimes(1)
})
