import { randomUUID } from 'expo-crypto'

import { chatWith } from '../chat/bots'
import { outbox } from '../chat/outbox'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

export type Start = {
  /** What it starts with, such as the words of a message. */
  text?: string
  /** The Bot it is meant for. */
  to?: string
  /** Why it opened by itself. */
  note?: string
}
type Sheet = Start & { key: number; open: boolean }

let current: Sheet = { key: 0, open: false }
/** What was written and not sent yet. Closing the sheet does not lose it. */
let unsent: Pick<Start, 'text' | 'to'> = {}
const listeners = new Set<() => void>()
const set = (next: Sheet) => {
  current = next
  for (const listener of listeners) listener()
}

/** The one sheet to write a Task in. Any page may open it. */
export const newTask = {
  write: (start: Start = {}): void => {
    if (start.text) unsent = { text: start.text, to: start.to }
    set({ ...unsent, ...start, key: current.key + 1, open: true })
  },
  keep: (text: string, to: string): void => {
    unsent = { text, to }
  },
  close: (): void => set({ ...current, open: false }),
  now: (): Sheet => current,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)

    return () => {
      listeners.delete(listener)
    }
  },
}

/** Puts a Task in the outbox, so it also goes out without a connection. Gives its chat. */
export function give(bot: string, rows: readonly AgentConversation[], text: string): string {
  const sessionId = chatWith(bot, rows)

  outbox.add({
    id: randomUUID(),
    streamId: randomUUID(),
    sessionId,
    text,
    files: [],
    at: Date.now(),
  })

  return sessionId
}
