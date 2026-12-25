import { expect, test } from 'bun:test'

import { deletionInput } from '@/lib/api/cloud-exit'

test('a deletion needs the exact Computer and typed confirmation', () => {
  const input = {
    resource: 'computer',
    computerId: crypto.randomUUID(),
    generation: 1,
    confirmation: 'DELETE',
  }

  expect(deletionInput.safeParse(input).success).toBe(true)
  for (const patch of [
    { confirmation: 'yes' },
    { resource: 'workspace' },
    { generation: undefined },
  ])
    expect(deletionInput.safeParse({ ...input, ...patch }).success).toBe(false)
})
