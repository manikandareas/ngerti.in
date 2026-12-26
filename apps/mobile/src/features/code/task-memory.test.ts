import { taskMemory } from './task-memory'

const server = {
  id: 'a',
  origin: 'https://one.example',
  name: 'Office',
  teamId: 'team',
  user: { id: 'me', name: 'Ada' },
}

test('only the original connection can reattach or read its task history', () => {
  const memory = taskMemory<string>()
  const second = { ...server, id: 'b' }

  memory.set(server, 'one', 'first')
  expect(memory.get(second, 'one')).toBeUndefined()
  expect(memory.get({ ...server }, 'one')).toBeUndefined()
  expect(memory.get(undefined, 'one')).toBeUndefined()
  memory.set(second, 'one', 'second')
  expect(memory.get(server, 'one')).toBe('first')
  memory.delete(server, 'one')
  expect(memory.get(server, 'one')).toBeUndefined()
  expect(memory.get(second, 'one')).toBe('second')
})
