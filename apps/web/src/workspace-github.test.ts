import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceGithub } from './workspace-github.ts'

const team = '0123456789abcdef01234567'
const path = `/_workspace/teams/${team}/github-installations`
const repo = `${path}/42/repositories/acme/project`
const installation = { installationId: 42, accountLogin: 'acme' }

test('GitHub repository views use the upstream workspace API', async () => {
  const originalFetch = globalThis.fetch
  const repository = { fullName: 'acme/project' }
  const pull = { number: 8, title: 'Update docs' }
  const detail = { ...pull, body: 'Documentation' }
  const actions = { runs: [{ id: 1 }], totalCount: 1 }
  const fixtures = new Map<string, unknown>([
    [`GET ${path}`, { installations: [installation] }],
    [`GET ${path}/42/repositories`, { repositories: [repository] }],
    [`GET ${repo}/pulls?state=open`, { pulls: [pull] }],
    [`GET ${repo}/pulls?state=closed`, { pullRequests: [pull] }],
    [`GET ${repo}/pulls/8`, detail],
    [`GET ${repo}/actions/runs?page=1`, actions],
    [`GET ${repo}/actions/runs?page=2`, actions],
  ])
  const calls: string[] = []

  globalThis.fetch = (async (url, init) => {
    const call = `${init?.method} ${url}`

    calls.push(call)
    if (call === `DELETE ${path}/42`) return new Response(null, { status: 204 })
    assert.ok(fixtures.has(call), call)

    return Response.json(fixtures.get(call))
  }) as typeof fetch

  try {
    assert.deepEqual(await workspaceGithub.atlasListGithubInstallations(team), [installation])
    assert.deepEqual(await workspaceGithub.atlasListGithubRepositories(team, 42), [repository])
    assert.deepEqual(await workspaceGithub.atlasListGithubPulls(team, 42, 'acme', 'project'), [pull])
    assert.deepEqual(await workspaceGithub.atlasListGithubPulls(team, 42, 'acme', 'project', 'closed'), [pull])
    assert.deepEqual(await workspaceGithub.atlasGetGithubPull(team, 42, 'acme', 'project', 8), detail)
    assert.deepEqual(await workspaceGithub.atlasListGithubActionRuns(team, 42, 'acme', 'project'), actions)
    assert.deepEqual(await workspaceGithub.atlasListGithubActionRuns(team, 42, 'acme', 'project', 2), actions)
    await workspaceGithub.atlasUnbindGithubInstallation(team, 42)
    assert.deepEqual(calls, [...fixtures.keys(), `DELETE ${path}/42`])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('desktop completes a GitHub installation after the browser returns', async () => {
  const originalFetch = globalThis.fetch
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const origin = 'http://127.0.0.1:9000'
  const authorizeUrl = 'https://api.example.test/github-app/install?ticket=fixture'

  Object.defineProperty(globalThis, 'window', { configurable: true, value: { ngertiinDesktop: {} } })
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin, hostname: '127.0.0.1' },
  })
  let state: string | null = null
  const calls: string[] = []

  globalThis.fetch = (async (url, init) => {
    const request = new URL(String(url), origin)

    calls.push(`${init?.method} ${request.pathname}`)
    if (request.pathname === `${path}/install-url`) {
      state = request.searchParams.get('state')
      assert.match(state ?? '', /^[a-f0-9]{48}$/u)
      assert.equal(request.searchParams.get('returnKind'), 'desktop')
      assert.equal(request.searchParams.get('returnOrigin'), origin)

      return Response.json({ url: authorizeUrl })
    }
    if (request.pathname === '/_desktop/personal-credential/authorize') {
      assert.deepEqual(JSON.parse(String(init?.body)), { provider: 'github', state, authorizeUrl })

      return Response.json({ provider: 'github', state, code: '42' })
    }
    assert.equal(request.pathname, path)
    assert.deepEqual(JSON.parse(String(init?.body)), { installationId: 42 })

    return Response.json(installation)
  }) as typeof fetch

  try {
    assert.deepEqual(await workspaceGithub.atlasStartGithubInstall(team), installation)
    assert.deepEqual(calls, [
      `GET ${path}/install-url`,
      'POST /_desktop/personal-credential/authorize',
      `POST ${path}`,
    ])
  } finally {
    globalThis.fetch = originalFetch
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor)
    else Reflect.deleteProperty(globalThis, 'window')
    if (locationDescriptor) Object.defineProperty(globalThis, 'location', locationDescriptor)
    else Reflect.deleteProperty(globalThis, 'location')
  }
})
