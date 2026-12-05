import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'api-endpoint-'))

process.env.NGERTIIN_CLI_CONFIG = path.join(dir, 'cli.dev.test.yaml')
process.env.NGERTIIN_API_URL = 'http://127.0.0.1:3718'
delete process.env.ATLAS_API_URL

const { apiUrl, setApiUrl, deviceRegistrationAllowed, managedServiceAvailable } = await import('./api-endpoint.ts')
const { authSession } = await import('./auth-session.ts')

test('resetting the endpoint returns to the launch-time one, not a hosted service', () => {
  assert.equal(setApiUrl('https://ngertiin.example.com/path'), 'https://ngertiin.example.com')
  assert.equal(setApiUrl(null), 'http://127.0.0.1:3718')
  assert.equal(apiUrl(), 'http://127.0.0.1:3718')
  assert.equal(process.env.NGERTIIN_API_URL, 'http://127.0.0.1:3718')
  assert.equal(fs.existsSync(path.join(dir, 'cli.dev.test.api-url')), false)
})

test('development and installed devices can register with the selected self-hosted backend', () => {
  for (const url of ['http://127.0.0.1:8332', 'http://localhost:3718', 'https://dev.example.com']) {
    setApiUrl(url)
    assert.equal(deviceRegistrationAllowed(true), true, url)
    assert.equal(deviceRegistrationAllowed(false), true, url)
    assert.equal(managedServiceAvailable(), false)
  }
  setApiUrl(null)
  assert.equal(deviceRegistrationAllowed(true), true)
})

test('endpoint changes notify runtime listeners after the new endpoint takes effect', () => {
  setApiUrl(null)
  const endpoints: string[] = []
  const unsubscribe = authSession.subscribe((next) => {
    assert.equal(apiUrl(), next.api)
    endpoints.push(next.api)
  })

  setApiUrl('http://127.0.0.1:8332')
  setApiUrl('http://127.0.0.1:8332/')
  setApiUrl(null)
  assert.deepEqual(endpoints, ['http://127.0.0.1:8332', 'http://127.0.0.1:3718'])
  unsubscribe()
  setApiUrl('http://127.0.0.1:8332')
  assert.deepEqual(endpoints, ['http://127.0.0.1:8332', 'http://127.0.0.1:3718'])
  setApiUrl(null)
})
