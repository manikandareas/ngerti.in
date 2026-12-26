import { ApiError } from '../../api/client'

import { branchOf, ship } from './ship'

import type { ShipDeps, ShipInput } from './ship'
import type { Server } from '../../api/servers'

const mockKv = new Map<string, string>()
let mockIds = 0

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${String(++mockIds)}` }))
jest.mock('expo-sqlite/kv-store', () => ({
  getItemSync: (key: string) => mockKv.get(key) ?? null,
  setItemSync: (key: string, value: string) => {
    mockKv.set(key, value)
  },
  removeItemSync: (key: string) => mockKv.delete(key),
}))
jest.mock('../../api/servers', () => ({
  servers: { onRemove: jest.fn(), active: () => mockActive, signedIn: () => mockSignedIn },
}))

type Body = { action?: string; operationId?: string; newBranch?: string }
const server: Server = {
  id: 's',
  teamId: 't1',
  user: { id: 'user', name: 'A' },
  name: 'Local',
  origin: 'https://local.test',
}
let mockActive: Server | null
let mockSignedIn: boolean
const workspace = { path: '/project', computer: { ownerId: 'user', deviceId: 'desktop' } }
const input: ShipInput = {
  sessionId: 'task',
  expectedWorkspace: workspace,
  revision: 'seen',
  title: 'Fix login',
  draft: false,
}
const sent: [string, Body][] = []
const reads: string[] = []
let status: {
  available: boolean
  revision: string
  branch: string
  files: { path: string }[]
  remotes: string[]
  defaultBranches: { remote: string; branch: string }[]
  history: { commit: string; title: string }[]
}
let failures: Partial<Record<string, Error[]>>
let context: Record<string, unknown>
let lookup: Record<string, unknown>
let currentWorkspace: typeof workspace
let afterSend: (name: string) => void
const url = 'https://github.com/o/r/pull/1'
const branch = () => status.branch.split('...')[0]
const finishCommit = (newBranch?: string) => {
  status = {
    ...status,
    branch: newBranch ?? status.branch,
    files: [],
    revision: 'after',
    history: [
      { commit: 'result', title: input.title },
      { commit: 'before', title: 'Original' },
    ],
  }
}
const api = {
  get(path: string) {
    reads.push(path)
    if (!path.includes('/project-workspace/'))
      return Promise.resolve({ workspace: currentWorkspace })
    if (!path.includes('/pulls?')) return Promise.resolve(status)

    return Promise.resolve({
      head: branch(),
      commit: status.history[0]?.commit ?? null,
      dirty: !!status.files.length,
      remotes: status.remotes.map((name) => ({ name, fetch: 'o/r', push: 'o/r' })),
      installations: [{ id: 7, label: 'o' }],
      ...context,
    })
  },
  send(_method: string, path: string, body: Body) {
    const name = body.action ?? String(/pulls\/(\w+)/.exec(path)?.[1])
    const failure = failures[name]?.shift()

    sent.push([name, body])
    afterSend(name)
    if (failure) return Promise.reject(failure)
    if (name === 'commit') finishCommit(body.newBranch)
    if (name === 'lookup')
      return Promise.resolve({
        target: {
          head: branch(),
          commit: status.history[0]?.commit,
          headRepository: 'o/r',
          baseRepository: 'o/r',
          headRepositoryId: 1,
          baseRepositoryId: 1,
        },
        defaultBranch: 'main',
        baseWritable: true,
        pushed: !status.files.length,
        dirty: !!status.files.length,
        pulls: [],
        ...lookup,
      })
    if (body.action) return Promise.resolve({ ok: true, operationId: body.operationId })

    return Promise.resolve({ pull: { url } })
  },
}
const deps = { api, server } as unknown as ShipDeps
const refusal = (code: string, at = 409) => new ApiError(at, code, code)
const names = () => sent.map(([name]) => name)
const writes = () => names().filter((name) => name !== 'lookup')
const commits = () => sent.filter(([name]) => name === 'commit').map(([, body]) => body)
const steps: string[] = []
const go = () => ship(deps, input, (step) => steps.push(step))

beforeEach(() => {
  mockKv.clear()
  mockActive = server
  mockSignedIn = true
  context = {}
  lookup = {}
  currentWorkspace = workspace
  afterSend = jest.fn()
  reads.length = 0
  sent.length = 0
  steps.length = 0
  failures = {}
  status = {
    available: true,
    revision: 'seen',
    branch: 'fix',
    history: [{ commit: 'before', title: 'Original' }],
    files: [{ path: 'a.ts' }],
    remotes: ['origin'],
    defaultBranches: [{ remote: 'origin', branch: 'main' }],
  }
})

test('commits, publishes and opens the pull request, then forgets the operation', async () => {
  await expect(go()).resolves.toEqual({ url: 'https://github.com/o/r/pull/1' })
  expect(steps).toEqual(['commit', 'push', 'pull'])
  expect(writes()).toEqual(['commit', 'publish', 'create'])
  expect(commits()[0]).toMatchObject({ expectedRevision: 'seen', message: 'Fix login', all: true })
  expect(sent.at(-1)![1]).toMatchObject({ base: 'main', title: 'Fix login', installationId: 7 })
  expect(mockKv.get('ship.s')).toBe('{}')
})

test('a pull request that fails after the commit does not commit again', async () => {
  failures = { create: [refusal('project_pr_not_pushed')] }

  await expect(go()).rejects.toMatchObject({ code: 'partly', need: 'project_pr_not_pushed' })
  await expect(go()).resolves.toHaveProperty('url')
  expect(commits()).toHaveLength(1)
})

test('a lost reply resends the same commit, also after a restart', async () => {
  failures = { commit: [new TypeError('offline')] }
  await expect(go()).rejects.toThrow('offline')
  // The first one did arrive; only the saved body may go out again.
  finishCommit()
  let restarted!: typeof ship

  jest.isolateModules(() => {
    restarted = jest.requireActual<{ ship: typeof ship }>('./ship').ship
  })
  await restarted(deps, input, () => undefined)

  expect(commits()).toHaveLength(2)
  expect(commits()[1]).toEqual(commits()[0])
})

test('an unknown pull request is asked about with the same id', async () => {
  failures = { create: [refusal('project_pr_unknown')] }
  await expect(go()).rejects.toMatchObject({ need: 'project_pr_unknown' })
  await go()

  const creates = sent.filter(([name]) => name === 'create')

  expect(creates[1][1]).toEqual(creates[0][1])
  expect(names().filter((name) => name === 'publish')).toHaveLength(1)
})

test('a changed revision is stale, before and at the commit', async () => {
  status = { ...status, revision: 'other' }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(sent).toEqual([])

  status = { ...status, revision: 'seen' }
  failures = { commit: [refusal('project_git_changed')] }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(mockKv.get('ship.s')).toBe('{}')
})

test('the default branch is never committed to', async () => {
  status = { ...status, branch: 'main...origin/main' }

  await expect(go()).rejects.toMatchObject({ code: 'needs-branch' })
  expect(sent).toEqual([])
  expect(branchOf('main...origin/main [ahead 1]')).toBe('main')
  expect(branchOf('HEAD (no branch)')).toBeUndefined()
})

test.each(['no-remote', 'no-github'] as const)(
  'missing setup %s never starts a write',
  async (need) => {
    if (need === 'no-remote') status.remotes = []
    else context.installations = []

    await expect(go()).rejects.toMatchObject({ code: 'setup', need })
    expect(sent).toEqual([])
    expect(mockKv.size).toBe(0)
  },
)

test('a remote without a unique GitHub push target is unavailable', async () => {
  context.remotes = [{ name: 'origin', fetch: 'o/r', push: null }]

  await expect(go()).rejects.toMatchObject({ code: 'setup', need: 'no-remote' })
  expect(sent).toEqual([])
})

test('GitHub can refuse the selected installation or report a different default before commit', async () => {
  failures = { lookup: [refusal('project_github_unavailable')] }

  await expect(go()).rejects.toMatchObject({ code: 'setup', need: 'no-github' })
  lookup = { baseWritable: false }
  await expect(go()).rejects.toMatchObject({ code: 'setup', need: 'no-github' })
  lookup = { defaultBranch: 'fix' }
  await expect(go()).rejects.toMatchObject({ code: 'needs-branch' })
  expect(writes()).toEqual([])
  expect(mockKv.size).toBe(0)
})

test('a changed workspace or different HEAD across reads aborts the first attempt', async () => {
  currentWorkspace = { ...workspace, path: '/other' }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  currentWorkspace = workspace
  context.head = 'someone-else'
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(sent).toEqual([])
})

test('a new branch is checked against the source before, and against its own name after the commit', async () => {
  status.branch = 'main...origin/main'

  await expect(ship(deps, { ...input, newBranch: 'issue-12' }, jest.fn())).resolves.toEqual({ url })
  expect(commits()[0]).toMatchObject({ newBranch: 'issue-12', expectedWorkspace: workspace })
  expect(sent.at(-1)![1]).toMatchObject({ expected: { head: 'issue-12', commit: 'result' } })
})

test('an already committed Task pushes its reviewed revision to the tracked branch', async () => {
  status.files = []
  status.branch = 'fix...origin/fix [ahead 1]'

  await expect(go()).resolves.toEqual({ url })
  expect(writes()).toEqual(['push', 'create'])
  expect(sent.find(([name]) => name === 'push')?.[1]).toMatchObject({
    expectedRevision: 'seen',
    remote: 'origin',
  })
})

test('a partial shipment never changes remote, branch, commit, workspace or installation', async () => {
  failures = { publish: [new TypeError('offline')] }
  await expect(go()).rejects.toMatchObject({ code: 'partly' })
  sent.length = 0
  const clean = status

  status = { ...clean, branch: 'main' }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  status = { ...clean, history: [{ commit: 'different', title: 'A new change' }] }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  status = { ...clean, files: [{ path: 'new.ts' }] }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  status = clean
  await expect(ship(deps, { ...input, newBranch: 'other' }, jest.fn())).rejects.toMatchObject({
    code: 'stale',
  })
  await expect(
    ship(deps, { ...input, expectedWorkspace: { ...workspace, path: '/other' } }, jest.fn()),
  ).rejects.toMatchObject({ code: 'stale' })
  currentWorkspace = { ...workspace, path: '/other' }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  currentWorkspace = workspace
  context.remotes = [{ name: 'origin', fetch: 'o/different', push: 'o/different' }]
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  context = { installations: [{ id: 8 }] }
  await expect(go()).rejects.toMatchObject({ code: 'partly', need: 'no-github' })
  expect(writes()).toEqual([])
  context = {}
  await expect(go()).resolves.toEqual({ url })
  expect(commits()).toHaveLength(0)
})

test('a lost commit reply must not allow a different checkout on retry', async () => {
  failures = { commit: [new TypeError('offline')] }
  await expect(go()).rejects.toThrow('offline')
  sent.length = 0
  status.branch = 'changed'
  status.revision = 'changed'
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(writes()).toEqual([])
})

test.each([
  { id: 'new' },
  { origin: 'https://other.test' },
  { teamId: 'other' },
  { user: { id: 'b', name: 'Other' } },
])('changing the active scope refuses even the first read (%p)', async (change) => {
  mockActive = { ...server, ...change }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(sent).toEqual([])
  expect(reads).toEqual([])
})

test('a sign-out while checking GitHub cannot start a commit', async () => {
  afterSend = () => {
    mockSignedIn = false
  }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(writes()).toEqual([])
})

test('switching teams mid-commit or between retries cannot publish', async () => {
  const other = { ...server, teamId: 'other' }

  afterSend = (name) => {
    if (name === 'commit') mockActive = other
  }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  await expect(ship({ ...deps, server: other }, input, jest.fn())).rejects.toMatchObject({
    code: 'stale',
  })
  expect(writes()).toEqual(['commit'])
})

test('a lost publish response reuses the operation even after the branch starts tracking', async () => {
  failures = { publish: [new TypeError('offline')] }
  await expect(go()).rejects.toMatchObject({ code: 'partly' })
  status.branch = 'fix...origin/fix'
  status.revision = 'published'
  await expect(go()).resolves.toEqual({ url })
  const publish = sent.filter(([name]) => name === 'publish')

  expect(publish).toHaveLength(2)
  expect(publish[1]).toEqual(publish[0])
  expect(commits()).toHaveLength(1)
})

test('a changed GitHub default or refused access cannot cause a new push on retry', async () => {
  failures = { create: [refusal('project_pr_not_pushed')] }
  await expect(go()).rejects.toMatchObject({ code: 'partly' })
  sent.length = 0
  lookup = { defaultBranch: 'release' }
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  failures = { lookup: [refusal('credential_not_selected', 403)] }
  await expect(go()).rejects.toMatchObject({ code: 'partly', need: 'no-github' })
  expect(writes()).toEqual([])
})

test('an existing open PR for the default branch is returned without creating another', async () => {
  lookup = { pulls: [{ base: 'main', state: 'open', url }], baseWritable: false }

  await expect(go()).resolves.toEqual({ url })
  expect(writes()).toEqual(['commit', 'publish'])
})

test('an unbound old operation cannot silently acquire the active user and team', async () => {
  mockKv.set('ship.s', JSON.stringify({ task: { committed: true } }))
  await expect(go()).rejects.toMatchObject({ code: 'stale' })
  expect(reads).toEqual([])
  expect(sent).toEqual([])
})
