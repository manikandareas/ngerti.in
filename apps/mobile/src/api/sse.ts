import { parseSseEvent } from '../../../web/shared/sse.ts'

/** The events of a stream. `onBytes` also fires for heartbeats, which are not events. */
export async function* sseEvents(
  body: ReadableStream<Uint8Array>,
  onBytes?: () => void,
): AsyncGenerator {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) return
      onBytes?.()
      buffer += decoder.decode(value, { stream: true })
      for (let end = /\r?\n\r?\n/.exec(buffer); end; end = /\r?\n\r?\n/.exec(buffer)) {
        const event = parseSseEvent(buffer.slice(0, end.index))

        buffer = buffer.slice(end.index + end[0].length)
        if (event !== null) yield event
      }
    }
  } finally {
    // The caller stopped listening: end the request too.
    await reader.cancel().catch(() => undefined)
  }
}
