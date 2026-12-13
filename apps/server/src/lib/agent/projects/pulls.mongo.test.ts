import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ObjectId } from 'mongodb'
import { config } from '@/config'
import { db, connectDb, closeDb } from '@/lib/db'
import { useGithubHttp } from '@/lib/test/doubles/github-http'
import { useGithubAppAuth } from '@/lib/test/doubles/github-app-auth'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useByosAccount } from '@/lib/test/doubles/byos-account'
import { useProjectHost } from '@/lib/test/doubles/project-host'
import { agentConversations } from '../db/shared'
import { projects, setupProjectIndexes } from './store'
import { projectWorkspaces } from './workspaces'
import {
  createProjectPull,
  inspectProjectPull,
  linkProjectPull,
  lookupProjectPulls,
  projectPullContext,
  reconcileProjectPull,
  settleProjectPull,
} from './pulls'
import { getPullOperation } from './pull-operations'
import type { PullCreate, PullTarget } from './pull-provider'
import type { AgentConversation } from '../db/shared'

const scope = { ownerId: new ObjectId().toHexString(), teamId: new ObjectId().toHexString() }
const computer = { ownerId: scope.ownerId, deviceId: 'pull-fixture' }
const projectId = randomUUID(),
  sessionId = randomUUID(),
  runtimeId = `local_${scope.ownerId}_${computer.deviceId}_codex`
const selection = { headRemote: 'origin', baseRemote: 'upstream', installationId: 3456789 }
const headRepository = {
  id: 101,
  full_name: 'example/fork',
  default_branch: 'main',
  source: { id: 100, full_name: 'example/upstream' },
}
const baseRepository = { id: 100, full_name: 'example/upstream', default_branch: 'main' }
let path: string,
  commit: string,
  connected = true,
  posts: unknown[] = [],
  nextNumber = 1
let mode: 'normal' | 'lost' | 'invisible' | 'rejected' = 'normal'
let providerPulls: Record<string, unknown>[] = []
let pullReadFailure = false,
  remoteSha: string,
  checks: 'failed' | 'pending' | 'passed' = 'failed'
let wrongRepo = false
let pullPermission: 'read' | 'write' = 'write'
const localGit = (...args: string[]) => {
  const r = Bun.spawnSync(['git', '-C', path, ...args])

  if (r.exitCode) throw new Error(r.stderr.toString())

  return r.stdout.toString().trimEnd()
}
const rawPull = (number: number, base: string, merged = false) => ({
  number,
  title: 'Fixture PR',
  state: merged ? 'closed' : 'open',
  draft: !merged,
  created_at: new Date().toISOString(),
  merged_at: merged ? new Date().toISOString() : null,
  merged,
  head: { ref: 'feature/test', sha: commit, repo: headRepository },
  base: { ref: base, repo: baseRepository },
  mergeable_state: 'clean',
})

useGithubAppAuth({ generateAppJwt: () => 'fixture-jwt' })
useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) })
useByosAccount({
  findGithubInstallation: async () =>
    connected ? { installationId: selection.installationId, accountLogin: 'Fixture GitHub' } : null,
})
useProjectHost({
  inspectProjectRoot: async (_scope, _device, rootPath) => {
    expect(rootPath).toBe(path)

    return { rootPath: path, repositoryRoot: path, computer }
  },
  runProjectCommand: async (_scope, _computer, command) => {
    expect(_scope).toEqual(scope)
    expect(_computer).toEqual(computer)
    const r = Bun.spawnSync(['sh', '-c', command])

    return { exitCode: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() }
  },
})
useGithubHttp({
  githubFetch: async (url, init) => {
    const parsed = new URL(url)

    expect(parsed.origin).toBe('https://api.github.com')
    const pathname = parsed.pathname

    if (pathname === '/app/installations/' + String(selection.installationId))
      return Response.json({
        id: selection.installationId,
        account: { id: 100, login: 'example', type: 'Organization' },
        permissions: {
          pull_requests: pullPermission,
          contents: 'read',
          checks: 'read',
          statuses: 'read',
        },
        events: ['pull_request', 'check_suite', 'status'],
        suspended_at: null,
      })
    if (pathname.endsWith('/access_tokens'))
      return Response.json({ token: 'fixture-provider-token', expires_at: '2099-01-01T00:00:00Z' })
    if (pathname === '/repos/example/fork')
      return Response.json(wrongRepo ? { ...headRepository, id: 999 } : headRepository)
    if (pathname === '/repos/example/upstream') return Response.json(baseRepository)
    if (pathname.includes('/branches/')) {
      const branch = decodeURIComponent(pathname.split('/branches/')[1]!)

      return Response.json({
        name: branch,
        commit: { sha: branch === 'feature/test' ? remoteSha : commit },
      })
    }
    if (pathname.endsWith('/pulls') && init.method === 'POST') {
      if (typeof init.body !== 'string') throw new Error('Expected a JSON request body')
      const body = JSON.parse(init.body)

      posts.push(body)
      if (mode === 'rejected') return new Response('validation failed', { status: 422 })
      if (mode === 'invisible') throw new Error('transport vanished before provider observation')
      const pull = rawPull(nextNumber++, body.base)

      providerPulls.push(pull)
      if (mode === 'lost') throw new Error('response lost after effect')

      return Response.json(pull, { status: 201 })
    }
    if (pathname.endsWith('/pulls')) {
      const base = parsed.searchParams.get('base'),
        state = parsed.searchParams.get('state')

      return Response.json(
        providerPulls.filter(
          (p) =>
            (!base || (p.base as { ref: string }).ref === base) &&
            (state !== 'open' || p.state === 'open'),
        ),
      )
    }
    if (pathname.includes('/check-runs'))
      return Response.json({
        total_count: 1,
        check_runs: [
          {
            status: checks === 'pending' ? 'in_progress' : 'completed',
            conclusion: checks === 'failed' ? 'failure' : checks === 'pending' ? null : 'success',
          },
        ],
      })
    if (pathname.endsWith('/status')) return Response.json({ state: 'success', total_count: 1 })
    if (pathname.endsWith('/reviews'))
      return Response.json([
        { user: { login: 'reviewer' }, state: 'CHANGES_REQUESTED' },
        { user: { login: 'reviewer' }, state: 'APPROVED' },
      ])
    if (/\/pulls\/\d+$/.test(pathname)) {
      if (pullReadFailure) return new Response('not available', { status: 404 })
      const number = Number(pathname.split('/').at(-1))

      return providerPulls.some((p) => p.number === number)
        ? Response.json(providerPulls.find((p) => p.number === number))
        : new Response('', { status: 404 })
    }
    throw new Error('Unexpected fixture provider request: ' + pathname)
  },
})

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Task pull requests with real Git, Mongo and a simulated GitHub provider',
  () => {
    beforeAll(async () => {
      path = await realpath(await mkdtemp(join(tmpdir(), 'ngertiin-project-pull-')))
      localGit('init', '-q', '-b', 'main')
      localGit('config', 'user.name', 'Fixture')
      localGit('config', 'user.email', 'fixture@example.test')
      await writeFile(join(path, 'file.txt'), 'fixture')
      localGit('add', '-A')
      localGit('commit', '-qm', 'base')
      localGit('switch', '-c', 'feature/test')
      commit = localGit('rev-parse', 'HEAD')
      remoteSha = commit
      localGit('remote', 'add', 'origin', 'https://github.com/example/fork.git')
      localGit('remote', 'add', 'upstream', 'git@github.com:example/upstream.git')
      await connectDb()
      await setupProjectIndexes()
      const now = new Date()

      await projects().insertOne({
        _id: projectId,
        ...scope,
        name: 'PR fixture',
        computer,
        rootPath: path,
        repositoryRoot: path,
        settings: {},
        revision: 1,
        createdAt: now,
        updatedAt: now,
      })
      await projectWorkspaces().insertOne({
        _id: projectId,
        ...scope,
        projectId,
        projectRootPath: path,
        computer,
        selection: { mode: 'root' },
        state: 'ready',
        managed: false,
        path,
        repositoryRoot: path,
        createdAt: now,
        updatedAt: now,
      })
      await agentConversations().insertOne({
        sessionId,
        userId: scope.ownerId,
        teamId: scope.teamId,
        title: 'PR fixture',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
        workspace: {
          kind: 'folder',
          path,
          runtimeId,
          computer,
          projectId,
          workspaceId: projectId,
          state: 'ready',
        },
        runtimeId,
        credentialAccess: {
          githubInstallationIds: [String(selection.installationId)],
          updatedAt: now,
          updatedBy: scope.ownerId,
        },
      } as AgentConversation)
    })
    afterAll(async () => {
      await agentConversations().deleteMany({ userId: scope.ownerId, teamId: scope.teamId })
      await projects().deleteMany(scope)
      await projectWorkspaces().deleteMany(scope)
      await db().collection('agent_project_pull_operations').deleteMany(scope)
      await db().collection('agent_project_pull_links').deleteMany(scope)
      await db().collection('agent_project_checkout_leases').deleteMany(scope)
      await closeDb()
      await rm(path, { recursive: true, force: true })
    })
    beforeEach(() => {
      connected = true
      posts = []
      providerPulls = []
      nextNumber = 1
      mode = 'normal'
      remoteSha = commit
      pullReadFailure = false
      wrongRepo = false
      pullPermission = 'write'
      checks = 'failed'
    })
    const payload = (target: PullTarget, base = 'main'): PullCreate => ({
      ...selection,
      expected: target,
      operationId: randomUUID(),
      base,
      title: 'Fixture PR',
      body: 'Review this fixture',
      draft: true,
    })

    test('remote fork identity, explicit create, same-ID retry, linked resource, CI/review status, merged settlement', async () => {
      const context = await projectPullContext(scope, sessionId)

      expect(context.remotes).toEqual([
        { name: 'origin', push: 'example/fork', fetch: 'example/fork' },
        { name: 'upstream', push: 'example/upstream', fetch: 'example/upstream' },
      ])
      expect(context.installations).toEqual([
        { id: selection.installationId, label: 'Fixture GitHub' },
      ])
      const preview = await lookupProjectPulls(scope, sessionId, selection)

      expect(preview.pushed).toBe(true)
      expect(preview.target.headRepositoryId).toBe(101)
      expect(preview.target.baseRepositoryId).toBe(100)
      const request = payload(preview.target)
      const created = await createProjectPull(scope, sessionId, request)

      expect(created.confirmation).toBe('created')
      expect(created.resource?.repository).toBe('example/upstream')
      expect(created.resource?.id).toBeTruthy()
      expect(posts).toEqual([
        {
          title: 'Fixture PR',
          body: 'Review this fixture',
          base: 'main',
          head: 'example:feature/test',
          head_repo: 'fork',
          maintainer_can_modify: false,
          draft: true,
        },
      ])
      expect((await createProjectPull(scope, sessionId, request)).resource?.id).toBe(
        created.resource?.id,
      )
      expect(posts).toHaveLength(1)
      const num = { ...selection, expected: preview.target, number: created.pull.number }
      const details = await inspectProjectPull(scope, sessionId, num)

      expect(details.ci).toBe('failed')
      expect(details.reviews).toEqual([{ user: 'reviewer', state: 'APPROVED' }])
      checks = 'pending'
      expect((await inspectProjectPull(scope, sessionId, num)).ci).toBe('pending')
      providerPulls = [rawPull(created.pull.number, 'main', true)]
      checks = 'passed'
      const merged = await inspectProjectPull(scope, sessionId, num)

      expect(merged.state).toBe('merged')
      expect(merged.ci).toBe('passed')
      // The fixture runs one server with an in-process reservation when Redis is absent.
      const nodeEnv = config.nodeEnv

      try {
        config.nodeEnv = 'development'
        const settled = await settleProjectPull(scope, sessionId, {
          ...num,
          resourceId: created.resource!.id,
        })

        expect(settled.projectOrganization?.settledAt).toBeTruthy()
      } finally {
        config.nodeEnv = nodeEnv
      }
    }, 30_000)
    test('lost installation write permission blocks creation after a valid lookup', async () => {
      const preview = await lookupProjectPulls(scope, sessionId, selection)

      pullPermission = 'read'
      await expect(
        createProjectPull(scope, sessionId, payload(preview.target)),
      ).rejects.toMatchObject({ code: 'project_github_permission' })
      expect(posts).toHaveLength(0)
    }, 30_000)
    test('no push and stale local/remote identity or access never dispatch a provider write', async () => {
      const preview = await lookupProjectPulls(scope, sessionId, selection)

      remoteSha = 'f'.repeat(40)
      await expect(
        createProjectPull(scope, sessionId, payload(preview.target)),
      ).rejects.toMatchObject({ code: 'project_pr_not_pushed' })
      expect(posts).toHaveLength(0)
      remoteSha = commit
      wrongRepo = true
      await expect(
        createProjectPull(scope, sessionId, payload(preview.target)),
      ).rejects.toMatchObject({ code: 'project_pr_target_changed' })
      wrongRepo = false
      connected = false
      await expect(
        createProjectPull(scope, sessionId, payload(preview.target)),
      ).rejects.toMatchObject({ code: 'credential_not_selected' })
      expect(posts).toHaveLength(0)
    }, 30_000)
    test('lost response is read-only on retry, and unresolved target blocks another operation until reconciliation', async () => {
      const preview = await lookupProjectPulls(scope, sessionId, selection)

      mode = 'lost'
      const first = payload(preview.target, 'release')

      await expect(createProjectPull(scope, sessionId, first)).rejects.toMatchObject({
        code: 'project_pr_unknown',
      })
      expect(posts).toHaveLength(1)
      const recovered = await reconcileProjectPull(scope, sessionId, first.operationId)

      expect(recovered.confirmation).toBe('reconciled')
      expect(recovered.resource).toBeTruthy()
      expect(posts).toHaveLength(1)
      mode = 'invisible'
      const second = payload(preview.target, 'another')

      await expect(createProjectPull(scope, sessionId, second)).rejects.toMatchObject({
        code: 'project_pr_unknown',
      })
      expect((await getPullOperation(scope, sessionId, second.operationId))?.state).toBe('unknown')
      await expect(createProjectPull(scope, sessionId, second)).rejects.toMatchObject({
        code: 'project_pr_unknown',
      })
      await expect(
        createProjectPull(scope, sessionId, payload(preview.target, 'another')),
      ).rejects.toMatchObject({ code: 'project_pr_reconcile_required' })
      expect(posts).toHaveLength(2)
      providerPulls.push(rawPull(nextNumber++, 'another'))
      expect((await reconcileProjectPull(scope, sessionId, second.operationId)).confirmation).toBe(
        'reconciled',
      )
      expect(posts).toHaveLength(2)
    }, 30_000)
    test('wrong fork cannot be linked; confirmed provider effect with unavailable link is recoverable without another POST', async () => {
      const preview = await lookupProjectPulls(scope, sessionId, selection)

      providerPulls.push({
        ...rawPull(88, 'main'),
        head: { ref: 'feature/test', sha: commit, repo: { id: 999, full_name: 'example/other' } },
      })
      await expect(
        linkProjectPull(scope, sessionId, { ...selection, expected: preview.target, number: 88 }),
      ).rejects.toMatchObject({ code: 'project_pr_target_changed' })
      expect(posts).toHaveLength(0)
      pullReadFailure = true
      const create = payload(preview.target, 'retry-link')
      const created = await createProjectPull(scope, sessionId, create)

      expect(created.linkPending).toBe(true)
      expect((await getPullOperation(scope, sessionId, create.operationId))?.state).toBe(
        'confirmed',
      )
      expect(posts).toHaveLength(1)
      pullReadFailure = false
      expect(
        (await reconcileProjectPull(scope, sessionId, create.operationId)).resource,
      ).toBeTruthy()
      expect(posts).toHaveLength(1)
    }, 30_000)
  },
)
