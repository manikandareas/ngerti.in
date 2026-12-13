import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { connectDb, closeDb, db } from '@/lib/db'
import { runProjectOperation, operationStatus } from './operations'

const scope = { ownerId: randomUUID(), teamId: randomUUID() }
const computer = { ownerId: scope.ownerId, deviceId: 'computer' }

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Project operation receipts on MongoDB and a real shell',
  () => {
    let home: string

    beforeAll(async () => {
      home = await mkdtemp(join(tmpdir(), 'project-operation-'))
      await connectDb()
    })
    afterAll(async () => {
      await db().collection('agent_project_operations').deleteMany(scope)
      await closeDb()
      await rm(home, { recursive: true, force: true })
    })
    const dispatch: NonNullable<Parameters<typeof runProjectOperation>[6]> = async (
      _scope,
      _computer,
      command,
    ) => {
      const result = Bun.spawnSync(['sh', '-c', command], { env: { ...process.env, HOME: home } })

      return {
        exitCode: result.exitCode,
        stdout: result.stdout.toString(),
        stderr: result.stderr.toString(),
      }
    }

    test('lost response is recovered with the same receipt; losing receipt cannot trigger another effect', async () => {
      const id = randomUUID()
      const command = 'printf x >> "$HOME/effect"'
      const run = (exec = dispatch) =>
        runProjectOperation(scope, computer, id, 'create', 'fingerprint', command, exec)

      await expect(
        run(async (...args) => {
          await dispatch(...args)
          throw new Error('disconnected after execution')
        }),
      ).rejects.toThrow('disconnected')
      expect((await operationStatus(scope, id)).status).toBe('unknown')
      const receipt = await run()

      expect((await operationStatus(scope, id)).status).toBe('succeeded')
      await run()
      expect(await readFile(join(home, 'effect'), 'utf8')).toBe('x')
      await expect(
        runProjectOperation(scope, computer, id, 'create', 'other', command, dispatch),
      ).rejects.toThrow('different parameters')
      await rm(join(home, '.ngertiin/project-receipts', receipt.id), { recursive: true })
      await expect(run()).rejects.toThrow('not confirmed')
      expect(await readFile(join(home, 'effect'), 'utf8')).toBe('x')
    })
    test('unknown before receipt cannot replay and failed receipt stays failed', async () => {
      const id = randomUUID()
      const run = (exec = dispatch) =>
        runProjectOperation(
          scope,
          computer,
          id,
          'create',
          'second',
          'printf y >> "$HOME/effect"',
          exec,
        )

      await expect(
        run(async () => {
          throw new Error('disconnected before receipt')
        }),
      ).rejects.toThrow()
      await expect(run()).rejects.toThrow('not confirmed')
      const failed = randomUUID()
      const fail = () =>
        runProjectOperation(scope, computer, failed, 'test', 'failure', 'exit 19', dispatch)

      await expect(fail()).rejects.toThrow('did not finish')
      await expect(fail()).rejects.toThrow('did not finish')
      expect((await operationStatus(scope, failed)).status).toBe('failed')
      expect(await readFile(join(home, 'effect'), 'utf8')).toBe('x')
    })
  },
)
