import { daysTo } from '../../copy/time'

import type { Part } from './transcript'
import type { Post } from './types'
import type { Work } from './use-linked'
import type { Decision } from '../deck/decisions'

/** A row of the list. */
export type Item =
  | { type: 'post'; key: string; post: Post; quote: boolean }
  | { type: 'day'; key: string; at: number }
  | { type: 'fresh'; key: 'fresh' }
  | { type: 'notice'; key: string; part: Extract<Part, { type: 'notice' }> }
  | { type: 'work'; key: string; work: Work }
  | { type: 'decision'; key: string; decision: Decision }

// The list keeps a row that is the same object, so a reply under way redraws only itself.
const rows = new WeakMap<Post, Item>()

/** A Bot quotes in every reply. That helps only where the quoted message is not in view already. */
const quotes = ({ mine, reply }: Post, above?: Post): boolean =>
  reply !== undefined &&
  (mine || reply.id === undefined || (reply.id !== above?.id && reply.id !== above?.reply?.id))

function rowOf(post: Post, above?: Post): Item {
  const known = rows.get(post)
  const quote = quotes(post, above)

  if (known && (known.type !== 'post' || known.quote === quote)) return known
  const [part] = post.parts
  const row: Item =
    part?.type === 'notice'
      ? { type: 'notice', key: post.id, part }
      : { type: 'post', key: post.id, post, quote }

  rows.set(post, row)

  return row
}

export function itemsOf(
  posts: readonly Post[],
  firstUnread: string | undefined,
  decisions: readonly Decision[],
  work: readonly Work[] = [],
): Item[] {
  const items: Item[] = []
  const anchored = new Map<string, Work[]>()

  for (const row of work)
    if (row.originMessageId) {
      const list = anchored.get(row.originMessageId) ?? []

      list.push(row)
      anchored.set(row.originMessageId, list)
    }
  let before = 0

  for (const [i, post] of posts.entries()) {
    const { id, at } = post

    if (at > 0 && (before === 0 || daysTo(at, before) !== 0))
      items.push({ type: 'day', key: `day:${id}`, at })
    if (at > 0) before = at
    if (id === firstUnread) items.push({ type: 'fresh', key: 'fresh' })
    items.push(rowOf(post, posts[i - 1]))
    for (const row of anchored.get(id) ?? [])
      items.push({ type: 'work', key: `work:${row.sourceId}/${row.sessionId}`, work: row })
  }

  return [
    ...items,
    ...decisions.map((decision): Item => ({ type: 'decision', key: decision.key, decision })),
  ]
}
