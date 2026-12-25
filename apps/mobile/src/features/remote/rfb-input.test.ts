import { keyEvent, keysym, pointerEvent, straight, typed } from './rfb-input'

test('RFB messages have the exact bytes', () => {
  expect([...pointerEvent(300, 5, 1)]).toEqual([5, 1, 1, 44, 0, 5])
  expect([...keyEvent(0xff0d, true)]).toEqual([4, 1, 0, 0, 0, 0, 0xff, 0x0d])
  expect(keysym('a')).toBe(0x61)
  expect(keysym('é')).toBe(0xe9)
  expect(keysym('🙂')).toBe(0x01000000 + 0x1f642)
  expect(keysym('\n')).toBe(0xff0d)
})

test('a change of the text becomes the keys that make it', () => {
  expect(typed('', 'a')).toEqual(['a'])
  expect(typed('teh', 'the ')).toEqual(['\b', '\b', 'h', 'e', ' '])
  expect(typed('ab🙂', 'ab')).toEqual(['\b'])
})

test('what the keyboard bends is typed straight', () => {
  expect(straight('echo “it’s” —force')).toBe('echo "it\'s" --force')
})
