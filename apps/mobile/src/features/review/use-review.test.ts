import { ApiError } from '../../api/client'

import { failureOf, readPatch, readReview } from './use-review'

import type { Api } from '../../api/client'

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }))
jest.mock('expo-crypto', () => ({}))
jest.mock('expo-sqlite/kv-store', () => ({}))
jest.mock('../../api/servers', () => ({ servers: { onRemove: jest.fn() } }))
jest.mock('../../api/hooks', () => ({}))
jest.mock('../../api/queries', () => ({}))
jest.mock('../code/groups', () => ({}))

const answering = (git: object, diff: object) =>
  ({
    get: (path: string) => Promise.resolve(path.includes('/diff?') ? diff : git),
  }) as unknown as Api

test('the listing takes its revision and branch from the git status', async () => {
  const api = answering(
    {
      available: true,
      revision: 'r',
      branch: 'fix...origin/fix',
      files: [{ path: 'x' }],
      remotes: ['upstream', 'origin'],
      defaultBranches: [
        { remote: 'upstream', branch: 'other' },
        { remote: 'origin', branch: 'main' },
      ],
    },
    {
      files: [
        { path: 'new', status: 'A', added: 3 },
        { path: 'gone', status: 'D' },
        { path: 'to', oldPath: 'from', status: 'R090' },
        { path: 'pic', status: 'M', binary: true },
      ],
      truncated: false,
    },
  )
  const review = await readReview(api, 't', 's')

  expect(review).toMatchObject({ revision: 'r', branch: 'fix', base: 'main', hasRemote: true })
  expect(review!.files.map((f) => [f.change, f.added, f.binary])).toEqual([
    ['added', 3, false],
    ['deleted', 0, false],
    ['renamed', 0, false],
    ['changed', 0, true],
  ])
  await expect(readReview(answering({ available: false }, {}), 't', 's')).resolves.toBeNull()
})

test('a binary patch and why a read failed', async () => {
  const api = answering({}, { patch: 'Binary files a/x and b/x differ\n', truncated: false })

  await expect(readPatch(api, 't', 's', 'x')).resolves.toMatchObject({ binary: true, hunks: [] })
  expect(failureOf(new ApiError(409, 'project_computer_unavailable', ''))).toBe('offline')
  expect(failureOf(new ApiError(409, 'project_git_unavailable', ''))).toBe('unsupported')
  expect(failureOf(new TypeError('x'))).toBe('failed')
})

test('a local-only checkout can still be reviewed', async () => {
  const api = answering(
    { available: true, revision: 'seen', branch: 'local', remotes: [], defaultBranches: [] },
    { files: [], truncated: false },
  )

  await expect(readReview(api, 't', 's')).resolves.toMatchObject({
    hasRemote: false,
    branch: 'local',
    revision: 'seen',
  })
})
