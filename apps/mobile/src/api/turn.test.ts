import { ApiError } from './client'
import { runTurn, stop } from './turn'

import type { Api } from './client'
import type { ChatBody, TurnEvent } from './turn'

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))

type Reply = (signal: AbortSignal) => Response | ApiError | Error | Promise<Response>

const body: ChatBody = {
  id: 'chat-1',
  teamId: 'team-1',
  streamId: 'stream-1',
  messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Halo' }] }],
  baseIndex: 4,
}
const delta = (text: string) => ({ type: 'text-delta', delta: text })
const complete = { type: 'atlas-turn-complete' }

const opened = (body: ReadableStream<Uint8Array>) => ({ status: 200, body }) as Response

/** Sends these events, then breaks like a lost socket unless the server closed it. */
const stream =
  (events: TurnEvent[], close = true): Reply =>
  () => {
    let sent = false

    return opened(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent) {
            if (close) controller.close()
            else controller.error(new TypeError('Network request failed'))

            return
          }
          sent = true
          controller.enqueue(
            new TextEncoder().encode(
              events.map((event) => `: beat\n\ndata: ${JSON.stringify(event)}\n\n`).join(''),
            ),
          )
        },
      }),
    )
  }
/** Opens, then sends nothing until the request is given up. */
const quiet: Reply = (signal) =>
  opened(
    new ReadableStream<Uint8Array>({
      start: (controller) =>
        signal.addEventListener('abort', () => controller.error(new Error('Aborted'))),
    }),
  )
const waiting =
  (value: unknown): Reply =>
  () =>
    ({ status: 202, json: () => Promise.resolve(value) }) as Response
/** Answers nothing until the request is given up, as `expo/fetch` does. */
const silence: Reply = (signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('Aborted'))))

function script(...replies: Reply[]) {
  const sent: Record<string, unknown>[] = []
  const paths: string[] = []
  const raw = async (path: string, init?: RequestInit) => {
    paths.push(path)
    sent.push(JSON.parse(init!.body as string) as Record<string, unknown>)

    const reply = replies.length > 1 ? replies.shift()! : replies[0]
    const answer = await reply(init!.signal!)

    if (answer instanceof Error) throw answer

    return answer
  }

  return { api: { raw } as Api, sent, paths }
}

function start(api: Api, more: { body?: ChatBody; resume?: boolean } = {}) {
  const events: TurnEvent[] = []
  const controller = new AbortController()
  const end = runTurn({
    api,
    body,
    onEvent: (event) => events.push(event),
    signal: controller.signal,
    ...more,
  })

  return { end, events, controller }
}

beforeEach(() => {
  jest.useFakeTimers()
})

afterEach(() => {
  jest.useRealTimers()
})

test('a stream that ends with atlas-turn-complete is one request', async () => {
  const { api, sent, paths } = script(
    stream([delta('Hai'), complete, { type: 'atlas-stream-done' }]),
  )
  const { end, events } = start(api)

  await jest.runAllTimersAsync()
  expect(await end).toBe('complete')
  expect(events).toEqual([delta('Hai'), complete])
  expect(paths).toEqual(['/agent/chat'])
  expect(sent).toEqual([{ ...body, clientCapabilities: { serverQueue: true, secretCard: true } }])
})

test('a stream that breaks is asked again from the next event', async () => {
  const { api, sent } = script(
    stream([delta('a'), delta('b'), delta('c')], false),
    stream([delta('d'), complete]),
  )
  const { end, events } = start(api)

  await jest.runAllTimersAsync()
  expect(await end).toBe('complete')
  expect(events).toEqual([delta('a'), delta('b'), delta('c'), delta('d'), complete])
  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual({
    id: 'chat-1',
    teamId: 'team-1',
    streamId: 'stream-1',
    messages: [],
    resume: true,
    resumeFrom: 3,
  })
})

test('a server that is still preparing gets the message again', async () => {
  const preparing = waiting({ status: 'preparing' })
  const { api, sent } = script(preparing, preparing, stream([complete]))
  const { end, events } = start(api)

  await jest.runAllTimersAsync()
  expect(await end).toBe('complete')
  expect(events).toEqual([complete])
  expect(sent.map(({ messages, resume }) => [messages, resume])).toEqual([
    [body.messages, undefined],
    [body.messages, undefined],
    [body.messages, undefined],
  ])
})

test('a message the server queued ends the call without failing', async () => {
  const { api, sent } = script(waiting({ status: 'queued', message: 'Wait', waitingFor: 'x' }))
  const { end, events } = start(api)

  expect(await end).toBe('paused')
  expect(events).toEqual([{ type: 'queued', message: 'Wait', waitingFor: 'x' }])
  expect(sent).toHaveLength(1)
})

test('a gateway that is down twice does not end the turn', async () => {
  const down: Reply = () => new ApiError(502, 'http_error', 'HTTP 502')
  const { api, sent } = script(down, down, stream([complete]))
  const { end, events } = start(api)

  await jest.runAllTimersAsync()
  expect(await end).toBe('complete')
  expect(events).toEqual([complete])
  // The first request may have been admitted, so the others only attach.
  expect(sent.map(({ resume }) => resume)).toEqual([undefined, true, true])
})

test('a transcript that is out of sync is not retried', async () => {
  const { api, sent } = script(() => new ApiError(409, 'transcript_out_of_sync', 'Stale', {}))
  const { end, events } = start(api)

  await jest.runAllTimersAsync()
  expect(await end).toBe('out_of_sync')
  expect(events).toEqual([])
  expect(sent).toHaveLength(1)
})

test.each([
  ['before the reply', silence],
  ['during the reply', quiet],
])('abort %s stops at once and leaves the Bot working', async (_, reply: Reply) => {
  const { api, paths } = script(reply)
  const { end, events, controller } = start(api)

  await jest.advanceTimersByTimeAsync(100)
  controller.abort()
  expect(await end).toBe('stopped')
  await jest.runAllTimersAsync()
  expect(events).toEqual([])
  expect(paths).toEqual(['/agent/chat'])
})

test('abort between two tries stops at once', async () => {
  const { api, sent } = script(() => new TypeError('Network request failed'))
  const { end, controller } = start(api)

  await jest.advanceTimersByTimeAsync(100)
  controller.abort()
  expect(await end).toBe('stopped')
  expect(sent).toHaveLength(1)
})

test('a server that sends nothing for 45 seconds is asked again', async () => {
  const { api, sent } = script(quiet, stream([complete]))
  const { end } = start(api)

  await jest.advanceTimersByTimeAsync(44_900)
  expect(sent).toHaveLength(1)
  await jest.advanceTimersByTimeAsync(700)
  expect(await end).toBe('complete')
  expect(sent[1]).toMatchObject({ resume: true, resumeFrom: 0 })
})

test('a server that never answers ends as one failure', async () => {
  const { api, sent } = script(silence)
  const { end, events } = start(api)

  await jest.runAllTimersAsync()
  expect(await end).toBe('failed')
  expect(sent).toHaveLength(11)
  expect(events).toEqual([{ type: 'error', errorText: 'Could not reconnect to this reply.' }])
})

test('a refusal is reported with its code and is not retried', async () => {
  const { api, sent } = script(() => new ApiError(403, 'forbidden', 'No access'))
  const { end, events } = start(api)

  expect(await end).toBe('failed')
  expect(events).toEqual([{ type: 'error', errorText: 'No access', errorCode: 'forbidden' }])
  expect(sent).toHaveLength(1)
})

test('an error in the stream fails the turn, one after its end does not', async () => {
  const error = { type: 'error', errorText: 'Boom', errorCode: 'internal' }
  const paused = { type: 'atlas-turn-paused', reason: 'error' }
  const failed = start(script(stream([error, paused])).api)
  const finished = start(script(stream([complete, error])).api)

  await jest.runAllTimersAsync()
  expect(await failed.end).toBe('failed')
  expect(failed.events).toEqual([error, paused])
  expect(await finished.end).toBe('complete')
  expect(finished.events).toEqual([complete])
})

test('resume attaches from the given event and sends no message', async () => {
  const { api, sent } = script(stream([{ type: 'atlas-turn-paused' }]))
  const { end } = start(api, { body: { ...body, resumeFrom: 7 }, resume: true })

  await jest.runAllTimersAsync()
  expect(await end).toBe('paused')
  expect(sent).toEqual([expect.objectContaining({ messages: [], resume: true, resumeFrom: 7 })])
})

test('stop asks the server to end the reply', async () => {
  const send = jest.fn(() => Promise.resolve({ ok: true }))

  await stop({ send } as unknown as Api, 'a/b')
  expect(send).toHaveBeenCalledWith('POST', '/agent/chat/a%2Fb/abort')
})

test('a session refusal retains HTTP status for outbox delivery', async () => {
  const { api } = script(() => new ApiError(401, 'http_error', 'Sign in again'))
  const { end, events } = start(api)

  expect(await end).toBe('failed')
  expect(events[0]).toMatchObject({ type: 'error', status: 401, errorCode: 'http_error' })
})
