import { pagesOf } from './pages'

import type { ReviewFile } from './use-review'

const file = (path: string, more: Partial<ReviewFile> = {}): ReviewFile => ({
  path,
  change: 'changed',
  added: 1,
  removed: 0,
  binary: false,
  ...more,
})
const hunk = (path: string) => ({ path, about: '', start: 1, lines: [] })
const read = { truncated: false, binary: false, status: 'ready' } as const

test('a file has a page for each hunk, and one page while it has none', () => {
  const pages = pagesOf(
    [file('a'), file('b'), file('logo.png', { binary: true }), file('big'), file('moved')],
    [
      { ...read, hunks: [hunk('a'), hunk('a')] },
      undefined,
      undefined,
      { ...read, truncated: true, hunks: [hunk('big')] },
      { ...read, hunks: [] },
    ],
  )

  expect(pages.map(({ at, nth, of, why }) => [at, nth, of, why])).toEqual([
    [0, 1, 2, undefined],
    [0, 2, 2, undefined],
    [1, 1, 1, 'loading'],
    [2, 1, 1, 'binary'],
    [3, 1, 1, 'big'],
    [4, 1, 1, 'empty'],
  ])
})

test('a file that arrives late leaves the pages before it where they were', () => {
  const files = [file('a'), file('b')]
  const first = { ...read, hunks: [hunk('a')] }
  const before = pagesOf(files, [first, undefined])
  const after = pagesOf(files, [first, { ...read, hunks: [hunk('b'), hunk('b')] }])

  expect(after[0].key).toBe(before[0].key)
  expect(after).toHaveLength(3)
})
