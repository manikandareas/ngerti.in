/* eslint-disable sonarjs/no-clear-text-protocols -- refusing them is what is tested */
import { ApiError, createApi } from './client'
import { normalizeOrigin } from './servers'

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'id-ID' }] }))
jest.mock('expo-secure-store', () => ({}))
jest.mock('expo-sqlite/kv-store', () => ({}))

test.each([
  ['ngertiin.contoh.id', 'https://ngertiin.contoh.id'],
  ['https://Ngertiin.Contoh.id/teams/x?y=1', 'https://ngertiin.contoh.id'],
  ['http://ngertiin.contoh.id', null],
  ['http://192.168.1.4:5010', null],
  ['ftp://ngertiin.contoh.id', null],
  ['not a host', null],
  ['', null],
])('%s → %s', (input, origin) => expect(normalizeOrigin(input)).toBe(origin))

test('a development build may use a private address', () => {
  expect(normalizeOrigin('http://192.168.1.4:5010', true)).toBe('http://192.168.1.4:5010')
  expect(normalizeOrigin('http://localhost:5010/x', true)).toBe('http://localhost:5010')
  expect(normalizeOrigin('http://172.20.0.2', true)).toBe('http://172.20.0.2')
  expect(normalizeOrigin('http://172.32.0.2', true)).toBeNull()
  expect(normalizeOrigin('http://10.example.com', true)).toBeNull()
  expect(normalizeOrigin('http://example.com', true)).toBeNull()
})

const respond = (status: number, body?: unknown) =>
  jest.fn(() =>
    Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status })),
  )

const make = (fetch: jest.Mock, onSignedOut = jest.fn(), session: string | null = 'nus_1') =>
  createApi({ origin: 'https://a', token: () => Promise.resolve(session), onSignedOut, fetch })

const sent = (fetch: jest.Mock) => {
  const [url, init] = fetch.mock.calls[0] as [string, RequestInit]

  return { url, init, headers: new Headers(init.headers) }
}

test('an error keeps the server code; a dead session signs out once', async () => {
  const onSignedOut = jest.fn()
  const fail = (status: number, code: string) =>
    make(respond(status, { error: { code, message: 'm' } }), onSignedOut)

  await expect(fail(409, 'expired').get('/x')).rejects.toMatchObject({
    status: 409,
    code: 'expired',
  })
  expect(onSignedOut).not.toHaveBeenCalled()
  await expect(fail(401, 'unauthorized').get('/x')).rejects.toBeInstanceOf(ApiError)
  expect(onSignedOut).toHaveBeenCalledTimes(1)
  await expect(fail(401, 'mfa_required').get('/x')).rejects.toMatchObject({ code: 'mfa_required' })
  await expect(fail(401, 'reauth_required').get('/x')).rejects.toMatchObject({ status: 401 })
  // A mistyped authenticator code.
  await expect(fail(401, 'invalid_mfa_code').get('/x')).rejects.toMatchObject({ status: 401 })
  expect(onSignedOut).toHaveBeenCalledTimes(1)
})

test('calls that fail together sign out once; without a session nothing signs out', async () => {
  const onSignedOut = jest.fn()
  const api = make(respond(401, {}), onSignedOut)

  await Promise.allSettled([api.get('/x'), api.get('/y')])
  expect(onSignedOut).toHaveBeenCalledTimes(1)

  await expect(make(respond(401, {}), onSignedOut, null).get('/x')).rejects.toMatchObject({
    code: 'http_error',
  })
  expect(onSignedOut).toHaveBeenCalledTimes(1)
})

test('every call names the app and carries the session, never cookies', async () => {
  const fetch = respond(200, { ok: true })

  await expect(make(fetch).get('/x', { a: 1, b: undefined, c: false })).resolves.toEqual({
    ok: true,
  })

  const { url, init, headers } = sent(fetch)

  expect(url).toBe('https://a/x?a=1&c=false')
  expect(headers.get('Authorization')).toBe('Bearer nus_1')
  expect(headers.get('X-Atlas-Client')).toMatch(/^ngertiin-ios\/\d/)
  expect(headers.get('X-Atlas-Locale')).toBe('id-ID')
  expect(init.credentials).toBe('omit')
})

test('a write sends its body and key; an empty reply is undefined', async () => {
  const fetch = respond(204)

  await expect(make(fetch).send('POST', '/x', { a: 1 }, 'key-1')).resolves.toBeUndefined()

  const { init, headers } = sent(fetch)

  expect(init.method).toBe('POST')
  expect(init.body).toBe('{"a":1}')
  expect(headers.get('Content-Type')).toBe('application/json')
  expect(headers.get('Idempotency-Key')).toBe('key-1')
})

test('raw keeps the headers a caller adds', async () => {
  const fetch = respond(200, {})

  await make(fetch).raw('/x', { headers: new Headers({ Accept: 'text/event-stream' }) })

  expect(sent(fetch).headers.get('Accept')).toBe('text/event-stream')
  expect(sent(fetch).headers.get('Authorization')).toBe('Bearer nus_1')
})
