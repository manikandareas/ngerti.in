import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareBrowserFixture() {
  const root = resolve(process.env.PROJECT_E2E_DIR ?? '.dev/project-workspace-e2e')
  const api = process.env.PROJECT_E2E_API ?? 'http://127.0.0.1:8342'
  const web = process.env.PROJECT_E2E_WEB ?? 'http://127.0.0.1:8341'

  assert.match(api, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.match(web, /^http:\/\/127\.0\.0\.1:\d+$/)
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
  const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(api + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })

    return { status: response.status, data: await response.json() }
  }
  const account = await request('/auth/me')

  assert.equal(account.data.email ?? account.data.user?.email, 'project-e2e@example.test')

  return { root, web, token, teamId, request }
}
