import { copy } from '../copy'
import { clock, when } from '../copy/time'

import type { RoomView } from '../features/office/rooms'

export const STALE_MS = 30 * 60_000

export type Snapshot = {
  office: string
  waiting: string
  talk: string
  count: number
  working: string
  unread?: string
  next?: string
  updated?: string
  stale?: boolean
  bots: { name: string; state: string; face?: string }[]
}

/** Whitelist even nested fields. The widget has no use for IDs, requests or URLs from the server. */
export function snapshot(
  rooms: readonly RoomView[],
  waiting: number,
  nextRoutine: number | undefined,
  at: number,
  face: (recipe: string, slot: number) => string | undefined,
): Snapshot {
  const { push, office } = copy()
  const working = rooms.reduce((n, room) => n + room.working, 0)
  const total = rooms.reduce((n, room) => n + room.total, 0)
  const priority = { asks: 0, working: 1, idle: 2 }
  const bots = rooms
    .flatMap((r) => r.bots)
    .sort((a, b) => priority[a.state] - priority[b.state])
    .slice(0, 3)
    .map(({ name, state, of }, slot) => ({
      name: Array.from(name).slice(0, 40).join(''),
      state: office.state[state],
      face: of.photo ? undefined : face(of.avatar, slot),
    }))

  return {
    bots,
    count: waiting,
    office: push.office,
    waiting: push.waiting,
    talk: push.talk,
    working: total ? office.working(working, total) : push.empty,
    next: nextRoutine ? `${push.next} · ${when(nextRoutine, at)}` : undefined,
    updated: at ? `${push.updated} ${clock(at)}` : undefined,
  }
}

export function timeline(view: Snapshot, at: number, now: number) {
  const staleAt = at + STALE_MS
  const first = { date: new Date(now), props: { ...view, stale: staleAt <= now } }

  return staleAt <= now || !at
    ? [first]
    : [first, { date: new Date(staleAt), props: { ...view, stale: true } }]
}
