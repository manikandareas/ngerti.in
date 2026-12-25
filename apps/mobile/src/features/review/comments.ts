// Review comments wait on the phone until they go to the Bot as one message.
import Storage from 'expo-sqlite/kv-store'

import { servers } from '../../api/servers'

export type Comment = { path: string; line: number; quote: string; text: string }

const keyOf = (server: string) => `review-comments.${server}`
const listeners = new Set<() => void>()
const NONE: Comment[] = []
// What was last read, so `list` returns the same array until something changes.
let cache: { raw: string; all: Record<string, Comment[]> } | undefined

function read(server: string): Record<string, Comment[]> {
  const raw = Storage.getItemSync(keyOf(server)) ?? '{}'

  if (cache?.raw !== raw) cache = { raw, all: JSON.parse(raw) as Record<string, Comment[]> }

  return cache.all
}

/** A removed and an added line can carry the same number, so the quoted line tells them apart. */
const same = (a: Comment, path: string, line: number, quote: string) =>
  a.path === path && a.line === line && a.quote === quote

/** The comments of one Task at one revision, on the active server. */
export function reviewComments(sessionId: string, revision: string) {
  const key = `${sessionId} ${revision}`
  const list = (): Comment[] => {
    const server = servers.active()?.id

    return (server ? read(server)[key] : undefined) ?? NONE
  }
  const write = (comments: Comment[]) => {
    const server = servers.active()?.id

    if (!server) return
    const others = Object.entries(read(server)).filter(([name]) => name !== key)

    Storage.setItemSync(
      keyOf(server),
      JSON.stringify(Object.fromEntries(comments.length ? [...others, [key, comments]] : others)),
    )
    for (const listener of listeners) listener()
  }
  const without = (path: string, line: number, quote: string) =>
    list().filter((comment) => !same(comment, path, line, quote))

  return {
    list,
    /** An empty text removes the comment. */
    set(path: string, line: number, quote: string, text: string): void {
      const next = { path, line, quote, text: text.trim() }
      const at = list().findIndex((comment) => same(comment, path, line, quote))

      if (!next.text) write(without(path, line, quote))
      else write(at < 0 ? [...list(), next] : list().with(at, next))
    },
    remove: (path: string, line: number, quote: string): void => write(without(path, line, quote)),
    clear: (): void => write([]),
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** The message for the Bot. */
export const asMessage = (comments: readonly Comment[]): string =>
  [
    'Review comments on your changes:',
    ...comments.map(
      ({ path, line, quote, text }) => `${path}:${String(line)}\n> ${quote}\n${text}`,
    ),
  ].join('\n\n')

servers.onRemove((server) => Storage.removeItemSync(keyOf(server)))
