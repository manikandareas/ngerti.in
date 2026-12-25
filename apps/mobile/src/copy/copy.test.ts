import { en } from './en'
import { id } from './id'

type Words = { [key: string]: string | readonly unknown[] | ((...args: never[]) => string) | Words }

/** Every leaf as text; a function gets digits, which read well as a number and as a name. */
function leaves(words: Words, path = ''): [string, string][] {
  return Object.entries(words).flatMap(([key, value]): [string, string][] => {
    const at = `${path}${key}`

    if (typeof value === 'string') return [[at, value]]
    if (typeof value === 'function')
      return [[at, (value as (...a: unknown[]) => string)('2', '2', '2')]]
    if (Array.isArray(value)) return value.map((item, i) => [`${at}.${String(i)}`, String(item)])

    return leaves(value as Words, `${at}.`)
  })
}

test('both languages have the same words, and none is empty', () => {
  const [first, second] = [leaves(id), leaves(en)]

  expect(second.map(([key]) => key)).toEqual(first.map(([key]) => key))
  expect([...first, ...second].filter(([, text]) => !text.trim())).toEqual([])
})
