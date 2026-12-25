import { blocksOf, textOf } from './blocks'

import type { Part } from './transcript'

const tool = (toolCallId: string): Part => ({
  type: 'tool',
  toolCallId,
  toolName: 'read',
  state: 'output-available',
})

test('words that a step cut in two read as one text, and the steps are counted apart', () => {
  const parts: Part[] = [
    { type: 'text', text: 'Aku cek dulu.' },
    { type: 'reasoning', text: 'private' },
    tool('a'),
    tool('b'),
    { type: 'text', text: 'Sudah beres.' },
    { type: 'file', fileName: 'laporan.pdf' },
  ]
  const { blocks, steps } = blocksOf(parts)

  expect(blocks).toEqual([
    { type: 'text', text: 'Aku cek dulu.\n\nSudah beres.' },
    { type: 'file', fileName: 'laporan.pdf' },
  ])
  expect(steps).toHaveLength(2)
  expect(textOf(parts)).toBe('Aku cek dulu.\n\nSudah beres.')
})
