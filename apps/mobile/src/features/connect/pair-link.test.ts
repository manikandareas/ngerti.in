import { redirectSystemPath } from '../../../app/+native-intent'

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

test('the browser consumes the auth callback without a second navigation', () => {
  for (const suffix of ['', '?code=example', '/#token', '#result']) {
    expect(redirectSystemPath({ path: 'ngertiin://google-callback' + suffix })).toBeNull()
  }
  const other = 'ngertiin://google-callbacks'

  expect(redirectSystemPath({ path: other })).toBe(other)
})

test('a pairing link keeps its fragment on the way into Connect', () => {
  const path = 'ngertiin://pair?server=https%3A%2F%2Fngertiin.contoh.id#' + secret

  expect(redirectSystemPath({ path })).toBe('/connect?link=' + encodeURIComponent(path))
})
