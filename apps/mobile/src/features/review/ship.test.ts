import { ApiError } from '../../api/client'

import { branchOf, ship } from './ship'

import type { ShipDeps, ShipInput } from './ship'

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
jest.mock('../../api/servers', () => ({ servers: { onRemove: jest.fn() } }))

type Body = { action?: string; operationId?: string }

const sent: [string, Body][] = []
let status: Record<string, unknown>
let failures: Partial<Record<string, Error[]>>

const api = {
  get: (path: string) =>
    Promise.resolve(path.includes('/pulls?') ? { installations: [{ id: 7 }] } : status),
  send(_method: string, path: string, body: Body) {
    const name = body.action ?? String(/pulls\/(\w+)/.exec(path)?.[1])
    const failure = failures[name]?.shift()

    sent.push([name, body])
    if (failure) return Promise.reject(failure)
    if (name === 'commit') status = { ...status, files: [], revision: 'after' }
    if (name === 'lookup')
      return Promise.resolve({ target: { head: 'fix' }, defaultBranch: 'main', pulls: [] })

    return Promise.resolve({ pull: { url: 'https://github.com/o/r/pull/1' } })
  },
}
const deps = { api, server: { id: 's', teamId: 't1' } } as unknown as ShipDeps
const input: ShipInput = {
  sessionId: 'task',
  expectedWorkspace: undefined,
  revision: 'seen',
  title: 'Fix login',
  draft: false,
}
const refusal = (code: string, at = 409) => new ApiError(at, code, code)
const names = () => sent.map(([name]) => name)
const commits = () => sent.filter(([name]) => name === 'commit').map(([, body]) => body)
const steps: string[] = []
const go = () => ship(deps, input, (step) => steps.push(step))

beforeEach(() => {
  mockKv.clear()
  sent.length = 0
  steps.length = 0
  failures = {}
  status = {
    available: true,
    revision: 'seen',
    branch: 'fix',
    files: [{ path: 'a.ts' }],
    remotes: ['origin'],
    defaultBranches: [{ remote: 'origin', branch: 'main' }],
  }
})

test('commits, publishes and opens the pull request, then forgets the operation', async () => {
  await expect(go()).resolves.toEqual({ url: 'https://github.com/o/r/pull/1' })
  expect(steps).toEqual(['commit', 'push', 'pull'])
  expect(names()).toEqual(['commit', 'publish', 'lookup', 'create'])
  expect(commits()[0]).toMatchObject({ expectedRevision: 'seen', message: 'Fix login', all: true })
  expect(sent[3][1]).toMatchObject({ base: 'main', title: 'Fix login', installationId: 7 })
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
  status = { ...status, files: [], revision: 'after' }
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
