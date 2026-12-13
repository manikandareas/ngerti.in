import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareCheckoutFixture() {
  const root = resolve(process.env.PROJECT_E2E_DIR ?? '.dev/project-workspace-e2e')
  const api = process.env.PROJECT_E2E_API ?? 'http://127.0.0.1:8342'

  assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/)
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
  const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()

  async function request(path, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(
      api + path + (path.includes('?') ? '&' : '?') + 'teamId=' + teamId,
      {
        method,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    )
    const json = response.headers.get('content-type')?.includes('json')

    if (!json) await response.body?.cancel()

    return { status: response.status, data: json ? await response.json() : null }
  }
  const { data: account } = await request('/auth/me')
  const user = account.user ?? account

  assert.equal(user.email, 'project-e2e@example.test')
  const deviceId = 'project-e2e-mac'
  const fixture = resolve(root, 'folders', 'checkout-e2e-' + randomUUID())
  const { status, data: project } = await request('/agent/projects/provision', {
    deviceId,
    rootPath: fixture,
    mode: 'clone',
    source: resolve(root, 'folders/demo'),
    operationId: randomUUID(),
  })

  assert.equal(status, 201)
  const options = '/agent/projects/' + project.id + '/checkouts'
  const git = (path, ...args) =>
    execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trim()
  const originalCommit = git(fixture, 'rev-parse', 'HEAD')
  const originalStatus = git(fixture, 'status', '--porcelain')
  const route = (id) => '/agent/conversations/' + id
  const makeBody = (selection, computer = deviceId) => ({
    id: randomUUID(),
    streamId: randomUUID(),
    teamId,
    runtimeId: 'local_' + user.id + '_' + computer + '_codex',
    workspace: { kind: 'folder', path: project.rootPath, projectId: project.id, selection },
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'Workspace preparation fixture only' }],
      },
    ],
  })
  const launch = async (body) => {
    const result = await request('/agent/chat', body)

    assert.equal(result.status, 200, JSON.stringify(result.data))
    const detail = (await request(route(body.id))).data

    assert.equal(detail.workspace.state, 'ready')
    assert.equal(detail.messages.filter((message) => message.role === 'user').length, 1)

    return detail.workspace
  }

  return {
    root,
    request,
    fixture,
    project,
    options,
    git,
    originalCommit,
    originalStatus,
    route,
    makeBody,
    launch,
  }
}
