import { expect, test } from 'bun:test'

import { mapInBatches } from './bounded-batches'

test('mention scans retain at most a page of conversations while returning every allowed row', async () => {
  let consumed = 0
  const batches: number[] = []

  async function* cursor() {
    for (let index = 0; index < 70; index++) {
      consumed++
      yield { index, readable: index % 2 === 0 }
    }
  }
  let examined = 0
  const result = await mapInBatches(cursor(), 32, async (batch) => {
    batches.push(batch.length)
    examined += batch.length
    expect(consumed).toBe(examined)

    return batch.filter((item) => item.readable).map(({ index }) => index)
  })

  expect(batches).toEqual([32, 32, 6])
  expect(result).toEqual(Array.from({ length: 35 }, (_, index) => index * 2))
})

test('a failed batch closes the async cursor without retaining or processing later records', async () => {
  let closed = false
  let consumed = 0

  async function* cursor() {
    try {
      for (let index = 0; index < 100; index++) { consumed++; yield index }
    } finally { closed = true }
  }
  await expect(mapInBatches(cursor(), 4, async () => { throw new Error('fixture read failed') }))
    .rejects.toThrow('fixture read failed')
  expect(consumed).toBe(4)
  expect(closed).toBe(true)
})
