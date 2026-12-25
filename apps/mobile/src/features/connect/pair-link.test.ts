import { parsePairLink } from './pair-link'

jest.mock('../../api/servers', () => ({
  normalizeOrigin: (input: string) => {
    const url = new URL(input)

    return url.protocol === 'https:' ? url.origin : null
  },
}))

const secret = 'abcDEF_-123456789012'
const good = { origin: 'https://ngertiin.contoh.id', secret }

test.each([
  [`https://ngertiin.contoh.id/pair#${secret}`, good],
  [`ngertiin://pair?server=https%3A%2F%2Fngertiin.contoh.id#${secret}`, good],
  [`http://ngertiin.contoh.id/pair#${secret}`, null],
  [`https://ngertiin.contoh.id/other#${secret}`, null],
  ['https://ngertiin.contoh.id/pair', null],
  ['WIFI:S:home;;', null],
])('%s', (text, expected) => expect(parsePairLink(text)).toEqual(expected))
