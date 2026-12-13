// Provision only the isolated fixture with an independently verified, real
// GitHub App installation. The Task selects it through the ordinary account API.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'

const server = createRequire(new URL('../apps/server/package.json', import.meta.url))
const { ObjectId } = server('mongodb')

const root = resolve('.dev/project-workspace-e2e')

assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
const app = JSON.parse(await readFile(resolve(root, 'live-github-app-private.json'), 'utf8'))

assert.ok(app.id && app.slug && app.pem)
process.env.GITHUB_APP_ID = String(app.id)
process.env.GITHUB_APP_SLUG = app.slug
process.env.GITHUB_APP_PRIVATE_KEY = app.pem
const id = Number(process.argv[2])

assert.ok(Number.isSafeInteger(id) && id > 0)
const f = JSON.parse(await readFile(resolve(root, 'live-github-branch.json'), 'utf8'))

assert.equal(f.githubRepository, 'manikandareas/ngertiin-project-e2e-20261203')
const { getInstallation, listInstallationRepositories } =
  await import('../apps/server/src/lib/byos/github')
const installation = await getInstallation(id)

assert.equal(installation.appId, app.id)
assert.equal(installation.repositorySelection, 'selected')
assert.equal(installation.account.login, 'manikandareas')
assert.equal(installation.permissions.contents, 'read')
assert.equal(installation.permissions.pull_requests, 'write')
assert.equal(installation.permissions.checks, 'read')
assert.equal(installation.permissions.statuses, 'read')
assert.deepEqual(
  (await listInstallationRepositories(id)).map((repo) => repo.fullName),
  [f.githubRepository],
)

const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
const request = async (path: string, body?: unknown, method = body ? 'PATCH' : 'GET') => {
  const response = await fetch('http://127.0.0.1:8342' + path + '?teamId=' + teamId, {
    method,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60_000),
  })
  const value = await response.json()

  assert.equal(response.status, 200, `${path}: ${value.error?.code ?? response.status}`)

  return value
}
const account = await request('/auth/me'),
  user = account.user ?? account

assert.equal(user.email, 'project-e2e@example.test')
const path = '/agent/conversations/' + f.taskId
const task = await request(path)

assert.ok(
  task.workspace.path.startsWith(
    resolve(root, 'real-codex-mac/host-home/.ngertiin/project-worktrees') + '/',
  ),
)
const { connectDb, closeDb } = await import('../apps/server/src/lib/db')
const { teamByosBindings, emptyTeamByosBindings } = await import('../apps/server/src/models/team')
const requestedSelection = {
  credentialAccess: {
    githubInstallationIds: [String(id)],
    deviceIds: [task.workspace.computer.deviceId],
  },
}

await connectDb()
try {
  const team = new ObjectId(teamId)
  const collection = teamByosBindings()
  const existing = await collection.findOne({ _id: team })

  assert.ok(
    !existing?.githubInstallations?.some((binding) => binding.installationId !== id),
    'The fixture may not contain an unrelated installation.',
  )
  if (!existing)
    await collection.insertOne({ _id: team, ...emptyTeamByosBindings(), updatedAt: new Date() })
  if (!existing?.githubInstallations?.some((binding) => binding.installationId === id))
    await collection.updateOne(
      { _id: team },
      {
        $push: {
          githubInstallations: {
            id: new ObjectId(),
            installationId: id,
            accountLogin: installation.account.login,
            accountType: installation.account.type,
            accountId: installation.account.id,
            targetType: 'selected',
            createdAt: new Date(),
          },
        },
        $set: { updatedAt: new Date() },
      },
    )
  const setAllowList = (memberAllowList: string[]) =>
    collection.updateOne(
      { _id: team, 'githubInstallations.installationId': id },
      {
        $set: {
          'githubInstallations.$.access': {
            memberAllowList,
            ownerUserId: user.id,
            updatedAt: new Date(),
            updatedBy: user.id,
          },
        },
      },
    )

  try {
    await setAllowList([])
    const denied = await request(path + '/credentials', requestedSelection)

    assert.deepEqual(denied.options.githubInstallations, [])
    assert.deepEqual(denied.credentialAccess.githubInstallationIds, [])
  } finally {
    await setAllowList([user.id])
  }
} finally {
  await closeDb()
}
const selection = await request(path + '/credentials', requestedSelection)

assert.deepEqual(selection.credentialAccess.githubInstallationIds, [String(id)])
const pulls = await request(path + '/project-workspace/pulls')

assert.deepEqual(
  pulls.installations.map((row: any) => row.id),
  [id],
)
await writeFile(
  resolve(root, 'live-github-pulls-fixture.json'),
  JSON.stringify({ ...f, installationId: id }),
)
console.log(
  'Verified exactly one real GitHub App installation repository and selected it through the Task credential API:',
  id,
)
