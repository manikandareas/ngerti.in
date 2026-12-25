import { encodeKey, splitInput } from './keys'

test.each([
  ['esc', false, '\x1b'],
  ['tab', false, '\t'],
  ['up', false, '\x1b[A'],
  ['c', true, '\x03'],
  ['C', true, '\x03'],
  ['/', true, '\x1f'],
  ['halo', false, 'halo'],
  ['é', true, 'é'],
])('%s with ctrl %s', (key, ctrl, bytes) => expect(encodeKey(key, ctrl)).toBe(bytes))

test('a paste is cut by UTF-8 size and between characters', () => {
  expect(splitInput('aé🙂b', 4)).toEqual(['aé', '🙂', 'b'])
  expect(splitInput('a'.repeat(16385)).map((part) => part.length)).toEqual([16384, 1])
  expect(splitInput('')).toEqual([])
})
