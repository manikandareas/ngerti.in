import { afterEach, expect, mock, spyOn, test } from 'bun:test'

import { dimensions, embed, splitKnowledge } from './embeddings'

afterEach(() => mock.restore())

test('chunking preserves text, including emoji at the boundary', () => {
  const text = `${'🌱'.repeat(1199)}🎓${'海'.repeat(811)} ${'b'.repeat(600)}`
  const chunks = splitKnowledge(text)

  expect(chunks.join('')).toBe(text)
  expect(chunks.map((s) => Array.from(s).length)).toEqual([1200, 812, 600])
  expect(chunks.every((s) => s.isWellFormed())).toBe(true)
})

test('a batch follows input order even if provider rows arrive out of order', async () => {
  const a = Array<number>(dimensions).fill(1)
  const b = Array<number>(dimensions).fill(2)

  spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      data: [
        { index: 1, embedding: b },
        { index: 0, embedding: a },
      ],
    }),
  )
  expect(await embed(['one', 'two'], 'test')).toEqual([a, b])
})

test('invalid and unavailable embeddings fail closed without exposing provider errors', async () => {
  const row = { index: 0, embedding: Array<number>(dimensions).fill(1) }
  const request = spyOn(globalThis, 'fetch')

  for (const response of [
    Response.json({ data: [row, row] }),
    Response.json({ data: [row, { index: 1, embedding: [1] }] }),
    Response.json({ data: [row, { index: 1, embedding: Array<number>(dimensions).fill(0) }] }),
    new Response('sensitive upstream detail', { status: 429 }),
  ]) {
    request.mockResolvedValueOnce(response)
    await expect(embed(['one', 'two'], 'test')).rejects.toMatchObject({
      status: 503,
      code: 'knowledge_embedding_unavailable',
      message: 'Knowledge could not be embedded.',
    })
  }
})
