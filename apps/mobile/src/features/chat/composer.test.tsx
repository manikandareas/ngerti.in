import { mentionAt, namedIn } from './composer'

jest.mock('../talk/listen', () => ({}))

test.each([
  ['@', ''],
  ['halo @mo', 'mo'],
  ['halo @mochi ', null],
  ['tulis ke a@b.id', null],
  ['halo', null],
])('%p names %p', (text, typed) => expect(mentionAt(text)).toBe(typed))

test('a longer name does not also name the Bot whose name it starts with', () => {
  const members = [
    { id: '1', name: 'Mo' },
    { id: '2', name: 'Mochi' },
  ]

  expect(namedIn('@Mochi tolong cek', members)).toEqual(['2'])
  expect(namedIn('@Mo, lalu @Mochi', members)).toEqual(['1', '2'])
})
