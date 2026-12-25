import { keyEvent, keysym, pointerEvent } from './rfb-input'

test('RFB messages have the exact bytes', () => {
  expect([...pointerEvent(300, 5, 1)]).toEqual([5, 1, 1, 44, 0, 5])
  expect([...keyEvent(0xff0d, true)]).toEqual([4, 1, 0, 0, 0, 0, 0xff, 0x0d])
  expect(keysym('a')).toBe(0x61)
  expect(keysym('é')).toBe(0xe9)
  expect(keysym('🙂')).toBe(0x01000000 + 0x1f642)
  expect(keysym('\n')).toBe(0xff0d)
})
