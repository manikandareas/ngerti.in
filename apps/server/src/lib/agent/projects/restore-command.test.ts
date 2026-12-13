import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSnapshot, snapshotCommand } from './snapshots'
import { restoreCheckpointCommand } from './restore-command'

const ref = (c: string) => 'refs/ngertiin/checkpoints/' + c.repeat(64) + '/restore'

test('restore preserves HEAD, ignored files, staging and a recovery checkpoint; refuses stale or colliding files', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ngertiin-restore-')))

  try {
    const repo = join(root, "isolated 'worktree'")

    await mkdir(repo)
    const git = (...args: string[]) => {
      const result = Bun.spawnSync(['git', '-C', repo, ...args])

      if (result.exitCode) throw new Error(result.stderr.toString())

      return result.stdout.toString().trimEnd()
    }
    const run = (cmd: string) => Bun.spawnSync(['sh', '-c', cmd])
    const capture = (id: string) => {
      const result = run(snapshotCommand(repo, ref(id)))

      if (result.exitCode) throw new Error(result.stderr.toString())

      return parseSnapshot(result.stdout.toString())
    }

    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Restore Test')
    git('config', 'user.email', 'restore@example.test')
    await writeFile(join(repo, 'file.txt'), 'original')
    await writeFile(join(repo, 'collision.txt'), 'original collision')
    await writeFile(join(repo, '.gitignore'), 'ignored.txt\n')
    git('add', '-A')
    git('commit', '-qm', 'initial')
    await writeFile(join(repo, 'file.txt'), 'staged')
    git('add', 'file.txt')
    await writeFile(join(repo, 'file.txt'), 'unstaged')
    await writeFile(join(repo, 'untracked.bin'), new Uint8Array([0, 255, 1]))
    await writeFile(join(repo, 'ignored.txt'), 'keep')
    const target = capture('a')

    git('rm', 'collision.txt')
    await writeFile(join(repo, '.gitignore'), 'ignored.txt\ncollision.txt\n')
    await writeFile(join(repo, 'file.txt'), 'later')
    git('add', '-A')
    git('commit', '-qm', 'later')
    await writeFile(join(repo, 'collision.txt'), 'ignored and must not be overwritten')
    const preview = capture('b')
    const head = git('rev-parse', 'HEAD')
    const before = git('write-tree')
    const collision = run(restoreCheckpointCommand(repo, preview, target, ref('c')))

    if (collision.exitCode !== 25)
      throw new Error(String(collision.exitCode) + ': ' + collision.stderr.toString('utf8'))
    expect(collision.exitCode).toBe(25)
    expect(await readFile(join(repo, 'collision.txt'), 'utf8')).toBe(
      'ignored and must not be overwritten',
    )
    expect(git('write-tree')).toBe(before)
    await rm(join(repo, 'collision.txt'))
    await writeFile(join(repo, 'file.txt'), 'stale preview')
    expect(run(restoreCheckpointCommand(repo, preview, target, ref('d'))).exitCode).toBe(24)
    expect(await readFile(join(repo, 'file.txt'), 'utf8')).toBe('stale preview')
    const fresh = capture('e')
    const result = run(restoreCheckpointCommand(repo, fresh, target, ref('f')))

    if (result.exitCode) throw new Error(String(result.exitCode) + ': ' + result.stderr.toString('utf8'))
    expect(git('rev-parse', 'HEAD')).toBe(head)
    expect(git('branch', '--show-current')).toBe('main')
    expect(git('write-tree')).toBe(target.indexTree!)
    expect(await readFile(join(repo, 'file.txt'), 'utf8')).toBe('unstaged')
    expect(await readFile(join(repo, 'untracked.bin'))).toEqual(Buffer.from([0, 255, 1]))
    expect(await readFile(join(repo, 'ignored.txt'), 'utf8')).toBe('keep')
    expect(git('show', ref('f') + ':file.txt')).toBe('stale preview')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
