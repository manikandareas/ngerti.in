import { itemsOf } from './items'

import type { Post } from './types'

const post = (id: string, answers?: string, mine = false): Post => ({
  id,
  role: mine ? 'user' : 'assistant',
  mine,
  at: 0,
  parts: [{ type: 'text', text: id }],
  reply: answers === undefined ? undefined : { id: answers, author: 'Manik', text: answers },
})
const quoted = (...posts: Post[]) =>
  itemsOf(posts, undefined, []).flatMap((item) =>
    item.type === 'post' && item.quote ? [item.key] : [],
  )

test('a quote shows only where the message it quotes is not in view already', () => {
  expect(quoted(post('q', undefined, true), post('a', 'q'), post('b', 'q'))).toEqual([])
  expect(
    quoted(post('q', undefined, true), post('r', undefined, true), post('a', 'q'), post('b', 'r')),
  ).toEqual(['a', 'b'])
  // What the person chose to answer stays visible.
  expect(quoted(post('a'), post('m', 'a', true))).toEqual(['m'])
})

test('a linked task follows its own message, even after earlier messages load', () => {
  const task = {
    id: 'work',
    sourceId: 'bot',
    sessionId: 'task',
    title: 'Summary',
    at: 'now',
    mode: 'flow' as const,
    status: 'done' as const,
    originMessageId: 'question',
  }

  expect(
    itemsOf([post('before'), post('question'), post('after')], undefined, [], [task]).map(
      (row) => row.type,
    ),
  ).toEqual(['post', 'post', 'work', 'post'])
  expect(itemsOf([post('other')], undefined, [], [task]).map((row) => row.type)).toEqual(['post'])
})

test('a post keeps its row until the row changes', () => {
  const [q, a] = [post('q', undefined, true), post('a', 'q')]
  const [, first] = itemsOf([q, a], undefined, [])

  expect(itemsOf([q, a], undefined, [])[1]).toBe(first)
  expect(itemsOf([post('x'), a], undefined, [])[1]).toMatchObject({ quote: true })
})
