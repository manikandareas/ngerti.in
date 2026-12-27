// The replies of Tasks that this phone hears as they are written, one per conversation. A chat
// screen listens; leaving it stops the listening and never the Bot.
import { useSyncExternalStore } from 'react'

import { ApiError } from '../../api/client'
import { keys, queryClient } from '../../api/queries'
import { runTurn } from '../../api/turn'

import { applyEvent } from './transcript'

import type { Place } from './read'
import type { Message } from './stored'
import type { Turn } from './turns'
import type { RuntimeExecution } from '../../../../web/src/lib/runtimeExecution'
import type { ChatBody, TurnEvent } from '../../api/turn'

type Live = { turn: Turn; layout?: Turn; received: number; hearing?: AbortController }

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** How often a reply is asked for that cannot be followed. After that the stored copy counts. */
const TRIES = 3
/** As the first event they say that the message was not taken. */
const REFUSALS = ['error', 'agent-setup-required', 'conversation-busy', 'runtime-not-ready']
const lives = new Map<string, Live>()
const watched = new Map<string, number>()
const lost = new Map<string, number>()
const listeners = new Set<() => void>()
const keyOf = ({ server, id }: Place) => `${server.id} ${id}`

let paint: ReturnType<typeof setTimeout> | undefined

function notify() {
  clearTimeout(paint)
  paint = undefined
  for (const listener of listeners) listener()
}

function set(key: string, live: Live | undefined, typing = false): void {
  if (live) lives.set(key, live)
  else lives.delete(key)
  if (typing) paint ??= setTimeout(notify, 32)
  else notify()
}

/** The connection broke or the server no longer has the stream. It says nothing about the reply. */
const unheard = ({ type, errorCode }: TurnEvent): boolean =>
  type === 'error' &&
  (!errorCode || errorCode === 'stream_not_resumable' || errorCode === 'stream_unresumable')

function refresh({ server, id }: Place): void {
  void queryClient.invalidateQueries({ queryKey: keys.conversation(server.id, id) })
  void queryClient.invalidateQueries({ queryKey: keys.conversations(server.id, server.teamId) })
}

/**
 * Runs one request and keeps what it says. `first` hears whether the server took the message:
 * `undefined`, or why it did not.
 */
async function hear(
  place: Place,
  body: ChatBody,
  from: Live,
  first?: (refused: Error | undefined) => void,
): Promise<void> {
  const key = keyOf(place)
  const { streamId } = body
  const hearing = new AbortController()
  let live: Live = { ...from, hearing }
  let taken = !first
  let broke = false
  const mine = () => lives.get(key)?.hearing === hearing
  const take = () => {
    taken = true
    lives.get(key)?.hearing?.abort()
    set(key, live)
    first?.(undefined)
  }

  if (taken) take()
  const end = await runTurn({
    api: place.api,
    body,
    resume: !first,
    signal: hearing.signal,
    onEvent: (event) => {
      if (unheard(event)) {
        broke = true
        if (!taken) first?.(new Error('The server did not get this message.'))

        return
      }
      if (!taken) {
        if (event.type === 'queued') return first?.(undefined)
        if (REFUSALS.includes(event.type))
          return first?.(
            new ApiError(
              event.status === 401 || event.errorCode === 'unauthorized' ? 401 : 400,
              text(event.errorCode) ?? event.type,
              text(event.errorText) ?? text(event.message) ?? '',
            ),
          )
        take()
        // A message sent from the outbox while nobody looks at its chat.
        if (!watched.get(key)) hearing.abort()
      }
      if (!mine()) return
      const { turn } = live
      const typing =
        (event.type === 'text-delta' || event.type === 'reasoning-delta') &&
        turn.messages.at(-1)?.state === 'streaming' &&
        !!turn.messages.at(-1)?.parts.length

      live = {
        hearing,
        received: live.received + 1,
        // Keep the list snapshot stable. Only the open bubble reads the growing text.
        layout: typing ? (live.layout ?? turn) : undefined,
        turn: {
          ...turn,
          runtime:
            event.type === 'runtime-state'
              ? ((event.snapshot as RuntimeExecution | null) ?? undefined)
              : turn.runtime,
          messages: applyEvent(turn.messages, event, streamId),
        },
      }
      set(key, live, typing)
    },
  })

  if (!taken) {
    if (end === 'out_of_sync') first?.(new ApiError(409, 'transcript_out_of_sync', ''))
    else first?.(undefined)

    return
  }
  if (!mine()) return
  // With nobody there the stored copy counts, once someone comes.
  if (end === 'stopped')
    set(key, watched.get(key) ? { ...live, layout: undefined, hearing: undefined } : undefined)
  else if (broke) {
    lost.set(streamId, (lost.get(streamId) ?? 0) + 1)
    set(key, undefined)
  } else
    set(key, {
      ...live,
      layout: undefined,
      hearing: undefined,
      turn: { ...live.turn, ended: true },
    })
  refresh(place)
}

export const live = {
  get: (place: Place): Turn | undefined => lives.get(keyOf(place))?.turn,
  layout(place: Place): Turn | undefined {
    const current = lives.get(keyOf(place))

    return current?.layout ?? current?.turn
  },

  /** Listens to a reply that already runs, from where it was left. */
  follow(place: Place, streamId: string): void {
    const now = lives.get(keyOf(place))
    const same = now?.turn.streamId === streamId

    if (same && (now.hearing || now.turn.ended)) return
    if ((lost.get(streamId) ?? 0) >= TRIES) return
    const from = same ? now : { turn: { streamId, messages: [], ended: false }, received: 0 }
    const { server, id } = place

    void hear(
      place,
      { id, teamId: server.teamId, streamId, messages: [], resumeFrom: from.received },
      from,
    )
  },

  /** Sends a message. Resolves once the server has it, and rejects with why it has not. */
  start: (place: Place, body: ChatBody, message: Message): Promise<void> =>
    new Promise((resolve, reject) => {
      const turn = { streamId: body.streamId, messages: [message], ended: false }

      void hear(place, body, { turn, received: 0 }, (refused) =>
        refused ? reject(refused) : resolve(),
      )
    }),

  /** Someone looks at this chat until the returned function is called. */
  watch(place: Place): () => void {
    const key = keyOf(place)

    watched.set(key, (watched.get(key) ?? 0) + 1)

    return () => {
      const left = (watched.get(key) ?? 1) - 1

      if (left) {
        watched.set(key, left)

        return
      }
      watched.delete(key)
      lives.get(key)?.hearing?.abort()
      set(key, undefined)
    }
  },

  /** The app went away: the system cuts the connection anyway. `follow` goes on from here. */
  pause: (place: Place): void => lives.get(keyOf(place))?.hearing?.abort(),

  /** A fresh start for replies that could not be followed, such as after a lost connection. */
  forgive: (): void => lost.clear(),

  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },
}

const idle = () => () => undefined

export const useLive = (place: Place | undefined, focused: boolean): Turn | undefined =>
  useSyncExternalStore(focused ? live.subscribe : idle, () => place && live.layout(place))

export const useReply = (place: Place, id: string) =>
  useSyncExternalStore(live.subscribe, () => {
    const last = live.get(place)?.messages.at(-1)

    return last?.id === id ? last.parts : undefined
  })
