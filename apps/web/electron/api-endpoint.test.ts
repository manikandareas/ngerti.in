import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api-endpoint-'))

process.env.NGERTIIN_CLI_CONFIG = path.join(dir, 'cli.dev.test.yaml')
process.env.NGERTIIN_API_URL = 'http://127.0.0.1:3718'
delete process.env.ATLAS_API_URL

const { apiUrl, setApiUrl, deviceRegistrationAllowed } = await import('./api-endpoint.ts')
const { authSession } = await import('./auth-session.ts')

test('resetting the endpoint returns to the launch-time one, not a hosted service', () => {
  assert.equal(setApiUrl('https://ngertiin.example.com/path'), 'https://ngertiin.example.com')
  assert.equal(setApiUrl(null), 'http://127.0.0.1:3718')
  assert.equal(apiUrl(), 'http://127.0.0.1:3718')
  assert.equal(process.env.NGERTIIN_API_URL, 'http://127.0.0.1:3718')
  assert.equal(fs.existsSync(path.join(dir, 'cli.dev.test.api-url')), false)
})

test('dev devices stay off Cloud, including normalized hostnames and alternate ports', () => {
  for (const url of [
    'http://127.0.0.1:8332',
    'http://127.0.0.1:8332/',
    'https://localhost.:443/path',
    'http://127.0.0.1:8332:8080',
  ]) {
    setApiUrl(url)
    assert.equal(deviceRegistrationAllowed(true), false, url)
    assert.equal(deviceRegistrationAllowed(false), true, 'installed Desktop still registers')
  }
  for (const url of ['http://127.0.0.1:3718', 'http://localhost:3718', 'https://dev.example.com']) {
    setApiUrl(url)
    assert.equal(deviceRegistrationAllowed(true), true, url)
  }
  setApiUrl(null)
  assert.equal(deviceRegistrationAllowed(true), true)
})

test('endpoint changes notify runtime listeners after the new endpoint takes effect', () => {
  setApiUrl(null)
  const allowed: boolean[] = []
  const unsubscribe = authSession.subscribe(() => allowed.push(deviceRegistrationAllowed(true)))

  setApiUrl('http://127.0.0.1:8332')
  setApiUrl('http://127.0.0.1:8332/')
  setApiUrl(null)
  assert.deepEqual(allowed, [false, true])
  unsubscribe()
  setApiUrl('http://127.0.0.1:8332')
  assert.deepEqual(allowed, [false, true])
  setApiUrl(null)
})
