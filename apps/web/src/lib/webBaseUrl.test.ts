import assert from 'node:assert/strict'
import test from 'node:test'

// Resolved once at module load from the preload bridge, so each case installs
// its own `globalThis.api` and imports a fresh copy.
let caseId = 0

async function load(api: unknown) {
  const previous = (globalThis as { api?: unknown }).api

  ;(globalThis as { api?: unknown }).api = api
  try {
    return (await import(`./webBaseUrl.ts?case=${++caseId}`)) as typeof import('./webBaseUrl.ts')
  } finally {
    ;(globalThis as { api?: unknown }).api = previous
  }
}

test('takes the origin the main process resolved', async () => {
  const m = await load({ webBaseUrl: 'https://ngertiin.acme.internal' })

  assert.equal(m.WEB_BASE_URL, 'https://ngertiin.acme.internal')
  assert.ok(m.isAppWebUrl('/teams/x'))
  assert.ok(m.isAppWebUrl('https://ngertiin.acme.internal/teams/x'))
  assert.equal(m.isAppWebUrl('http://127.0.0.1:8331/teams/x'), null)
})

test('falls back in a non-browser environment without a bridge', async () => {
  assert.equal((await load(undefined)).WEB_BASE_URL, 'http://127.0.0.1:8331')
  assert.equal((await load({})).WEB_BASE_URL, 'http://127.0.0.1:8331')
  assert.equal((await load({ webBaseUrl: '' })).WEB_BASE_URL, 'http://127.0.0.1:8331')
})

test('uses the browser origin when the workspace client supplies a method fallback', async () => {
  const environment = globalThis as { location?: Location }
  const previous = environment.location

  environment.location = new URL('http://127.0.0.1:18331/teams/x') as unknown as Location
  try {
    const m = await load({ webBaseUrl: () => Promise.reject(new Error('Unimplemented')) })

    assert.equal(m.toAbsoluteAtlasUrl('/teams/x'), 'http://127.0.0.1:18331/teams/x')
    assert.ok(m.isAppWebUrl('/teams/x'))
  } finally {
    environment.location = previous
  }
})

test('subdomains are not app pages', async () => {
  const m = await load({ webBaseUrl: 'https://ngertiin.example.test' })

  // The chat-link handler used to accept any *.localhost host and hand it to
  // the deep-link resolver, which dropped the host and navigated to the bare
  // pathname — so a docs link opened whatever app page shared that path.
  assert.equal(m.isAppWebUrl('https://docs.ngertiin.example.test/connectors/capabilities'), null)
  assert.equal(m.isAppWebUrl('https://api.ngertiin.example.test/teams/x'), null)
})

test('a same-host URL on another scheme or port is not ours', async () => {
  const m = await load({ webBaseUrl: 'http://127.0.0.1:8331' })

  assert.equal(m.isAppWebUrl('https://127.0.0.1:8331/teams/x'), null)
  assert.equal(m.isAppWebUrl('http://127.0.0.1:8443/teams/x'), null)
})

test('a configured port is part of the identity, not an obstacle', async () => {
  const m = await load({ webBaseUrl: 'http://localhost:5173' })

  assert.ok(m.isAppWebUrl('http://localhost:5173/teams/x'))
  assert.equal(m.isAppWebUrl('http://localhost:4173/teams/x'), null)
})
