import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { db, connectDb, closeDb } from '@/lib/db'
import { agentConversations } from '../db/shared'
import { drainAgentProducers } from '../producer-drain'
import { acquireCheckoutLease } from './checkout-leases'
import { beginCheckoutRun, listProjectRuns, projectRuns } from './project-runs'
import { parseSnapshot, snapshotCommand } from './snapshots'
import type { TaskCheckout } from './task-binding'
import type { captureProjectSnapshot } from './snapshots'

const scope = { ownerId: randomUUID(), teamId: randomUUID() }
const computer = { ownerId: scope.ownerId, deviceId: 'git-fixture' }

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Project runs and checkout leases with MongoDB and real Git',
  () => {
    let home: string
    let checkout: TaskCheckout
    let second: TaskCheckout
    const git = (path: string, ...args: string[]) => {
      const result = Bun.spawnSync(['git', '-C', path, ...args])

      if (result.exitCode) throw new Error(result.stderr.toString())

      return result.stdout.toString().trimEnd()
    }
    const capture: typeof captureProjectSnapshot = async (_scope, _computer, path, ref) => {
      const result = Bun.spawnSync(['sh', '-c', snapshotCommand(path, ref)])

      if (result.exitCode) throw new Error(result.stderr.toString())

      return parseSnapshot(result.stdout.toString())
    }

    beforeAll(async () => {
      home = await mkdtemp(join(tmpdir(), 'project-run-'))
      await connectDb()
      git(home, 'init', '-q', '-b', 'main')
      git(home, 'config', 'user.name', 'Test')
      git(home, 'config', 'user.email', 'test@example.test')
      await writeFile(join(home, 'file.txt'), 'baseline\n')
      git(home, 'add', 'file.txt')
      git(home, 'commit', '-qm', 'baseline')
      const other = home + '-second'

      git(home, 'worktree', 'add', '-b', 'second', other)
      checkout = {
        path: home,
        repositoryRoot: home,
        computer,
        sessionId: randomUUID(),
        runtimeId: 'local_fixture_git_codex',
        projectId: randomUUID(),
        workspaceId: randomUUID(),
      }
      second = {
        ...checkout,
        path: other,
        repositoryRoot: other,
        sessionId: randomUUID(),
        workspaceId: randomUUID(),
      }
      await agentConversations().insertMany(
        [checkout, second].map((row) => ({
          sessionId: row.sessionId,
          teamId: scope.teamId,
          userId: scope.ownerId,
          runtimeId: row.runtimeId,
          workspace: {
            kind: 'folder',
            path: row.path,
            runtimeId: row.runtimeId,
            computer: row.computer,
            state: 'ready',
          },
        })) as never,
      )
    })
    afterAll(async () => {
      await drainAgentProducers(5_000)
      await db().collection('agent_project_checkout_leases').deleteMany(scope)
      await projectRuns().deleteMany(scope)
      await agentConversations().deleteMany({ teamId: scope.teamId, userId: scope.ownerId })
      await closeDb()
      await rm(home, { recursive: true, force: true })
      await rm(home + '-second', { recursive: true, force: true })
    })
    test('separate worktrees run concurrently, shared checkout is guarded, end settlement stores real diffs', async () => {
      const [one, two] = await Promise.all([
        beginCheckoutRun(scope, checkout, 'one', undefined, capture),
        beginCheckoutRun(scope, second, 'two', undefined, capture),
      ])

      await expect(
        beginCheckoutRun(scope, { ...checkout, sessionId: 'shared' }, 'other', undefined, capture),
      ).rejects.toThrow('owns this checkout')
      expect((await listProjectRuns(scope, checkout.sessionId))[0]?.state).toBe('awaiting_end')
      await writeFile(join(checkout.path, 'file.txt'), 'first run\n')
      await writeFile(join(second.path, 'file.txt'), 'second run\n')
      await Promise.all([one.finished({}), two.finished({})])
      expect(await drainAgentProducers(5_000)).toBe(true)
      const first = (await listProjectRuns(scope, checkout.sessionId))[0]
      const secondRun = (await listProjectRuns(scope, second.sessionId))[0]

      expect(first?.state).toBe('ready')
      expect(secondRun?.state).toBe('ready')
      expect(git(checkout.path, 'show', first!.end!.commit + ':file.txt')).toBe('first run')
      expect(git(second.path, 'show', secondRun!.end!.commit + ':file.txt')).toBe('second run')
      const next = await beginCheckoutRun(scope, checkout, 'next', undefined, capture)

      await writeFile(join(checkout.path, 'file.txt'), 'next run\n')
      await next.finished({})
      expect(await drainAgentProducers(5_000)).toBe(true)
      const record = (await listProjectRuns(scope, checkout.sessionId)).find(
        (row) => row.streamId === 'next',
      )!

      expect(git(checkout.path, 'show', record.baseline!.commit + ':file.txt')).toBe('first run')
      expect(git(checkout.path, 'show', record.end!.commit + ':file.txt')).toBe('next run')
    })
    test('interrupted run is not fabricated; a later idle confirmation releases its checkout', async () => {
      const old = await beginCheckoutRun(scope, checkout, 'interrupted', undefined, capture)

      await old.interrupted()
      expect(
        (await listProjectRuns(scope, checkout.sessionId)).find(
          (row) => row.streamId === 'interrupted',
        )?.state,
      ).toBe('pending')
      const next = await beginCheckoutRun(scope, checkout, 'reconciled', undefined, capture)
      const prior = (await listProjectRuns(scope, checkout.sessionId)).find(
        (row) => row.streamId === 'interrupted',
      )

      expect(prior?.state).toBe('unavailable')
      expect(prior?.end).toBeUndefined()
      await next.finished({ unsent: true })
    })
    test('recovered native execution retains original baseline and fences an older observer', async () => {
      const native = { sessionId: randomUUID(), epoch: randomUUID(), executionId: randomUUID() }
      const streamId = randomUUID()

      await writeFile(join(checkout.path, 'file.txt'), 'observed start\n')
      const old = await beginCheckoutRun(scope, checkout, streamId, undefined, capture, {
        origin: 'runtime',
        native,
        nativeSessionId: native.sessionId,
        stillActive: () => true,
      })
      const record = (await projectRuns().findOne({ ...scope, streamId }))!

      expect(record.baselineKind).toBe('observed')
      await writeFile(join(checkout.path, 'file.txt'), 'observed end\n')
      await old.interrupted()
      const recovery = await beginCheckoutRun(scope, checkout, randomUUID(), undefined, capture, {
        origin: 'runtime',
        native,
        existing: record,
        recoveredEnd: true,
        verifyEnd: async () => true,
      })

      await old.interrupted()
      await recovery.finished({})
      expect(await drainAgentProducers(5000)).toBe(true)
      const result = (await projectRuns().findOne({ _id: record._id }))!

      expect(result.state).toBe('ready')
      expect(result.endKind).toBe('recovered_observed')
      expect(result.baseline?.commit).toBe(record.baseline?.commit)
      expect(git(checkout.path, 'show', result.baseline!.commit + ':file.txt')).toBe(
        'observed start',
      )
      expect(git(checkout.path, 'show', result.end!.commit + ':file.txt')).toBe('observed end')
      expect(await projectRuns().countDocuments({ ...scope, nativeKey: record.nativeKey })).toBe(1)
    })
    test('an observed baseline that finishes during capture is not usable', async () => {
      const streamId = randomUUID()
      let observations = 0
      const run = await beginCheckoutRun(scope, checkout, streamId, undefined, capture, {
        origin: 'runtime',
        stillActive: () => ++observations === 1,
      })

      await run.finished({})
      const row = (await projectRuns().findOne({ ...scope, streamId }))!

      expect(row.state).toBe('unavailable')
      expect(row.reason).toBe('runtime_baseline_late')
      expect(row.baseline).toBeUndefined()
      expect(row.end).toBeUndefined()
    })
    test('overlapping folder and repository claims are atomic while sibling worktrees remain concurrent', async () => {
      const parent = { ...checkout, path: home, repositoryRoot: null }
      const nested = {
        ...checkout,
        sessionId: 'nested',
        path: join(home, 'nested'),
        repositoryRoot: join(home, 'nested'),
      }
      const results = await Promise.allSettled([
        acquireCheckoutLease(scope, parent, 'mutation', 'parent'),
        acquireCheckoutLease(scope, nested, 'run', 'nested'),
      ])

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
      const sibling = await acquireCheckoutLease(scope, second, 'mutation', 'sibling')

      await sibling.release()
      for (const result of results) if (result.status === 'fulfilled') await result.value.release()
    })
    test('unknown mutation ownership cannot be taken by a different operation', async () => {
      const first = await acquireCheckoutLease(scope, checkout, 'mutation', 'mutation1')

      await first.unknown()
      await expect(acquireCheckoutLease(scope, checkout, 'mutation', 'mutation2')).rejects.toThrow(
        'owns this checkout',
      )
      const recovery = await acquireCheckoutLease(scope, checkout, 'mutation', 'mutation1')

      await recovery.assertHeld()
      await recovery.release()
    })
  },
)
