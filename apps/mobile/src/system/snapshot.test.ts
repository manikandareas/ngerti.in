import { snapshot, timeline, STALE_MS } from './snapshot'

import type { RoomView } from '../features/office/rooms'

jest.mock('expo-localization', () => ({
  getCalendars: () => [{ uses24hourClock: true }],
  getLocales: () => [{ languageTag: 'en-US', languageCode: 'en' }],
}))

const at = Date.parse('2026-12-25T11:00:00Z')
const room = {
  name: 'private machine',
  id: 'private-id',
  working: 1,
  total: 4,
  bots: ['idle', 'working', 'asks', 'idle'].map((state, i) => ({
    state,
    name: `Bot ${String(i)}`,
    command: 'private command',
    id: 'private id',
    of: i === 2 ? { avatar: 'id', photo: 'https://private.example/pic' } : { avatar: 'sora' },
  })),
} as unknown as RoomView

test('only three safe names and states are published, with local faces and a time', () => {
  const face = jest.fn(() => 'file:///desk.png')
  const view = snapshot([room], 3, at + 3600_000, at, face)

  expect(view.bots.map((bot) => bot.name)).toEqual(['Bot 2', 'Bot 1', 'Bot 0'])
  expect(view.bots[0].face).toBeUndefined()
  expect(face).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(view)).not.toMatch(/private|command|sora/)
  expect(view.count).toBe(3)
  expect(view.next).toContain('Next Routine')
  expect(timeline(view, at, at).map((entry) => entry.props.stale)).toEqual([false, true])
  expect(timeline(view, at, at + STALE_MS).map((entry) => entry.props.stale)).toEqual([true])
})
