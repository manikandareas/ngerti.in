import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSnapshot, snapshotCommand } from './snapshots'

test('Git snapshots preserve staged and unstaged files, index, branch, commits and untracked binary', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ngertiin-snapshots-'))
  const repo = join(root, "work 'tree'")

  await mkdir(repo)
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(['git', '-C', repo, ...args])

    if (result.exitCode !== 0) throw new Error(result.stderr.toString())

    return result.stdout.toString().trimEnd()
  }

  try {
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 'Snapshot Test')
    git('config', 'user.email', 'snapshot@example.test')
    await writeFile(join(repo, 'staged.txt'), 'original\n')
    await writeFile(join(repo, 'rename.txt'), 'same content\n')
    await writeFile(join(repo, '.gitignore'), 'ignored.txt\n')
    git('add', '-A')
    git('commit', '-qm', 'initial')
    await writeFile(join(repo, 'staged.txt'), 'staged\n')
    git('add', 'staged.txt')
    await writeFile(join(repo, 'staged.txt'), 'unstaged\n')
    await writeFile(join(repo, 'untracked.bin'), new Uint8Array([0, 255, 1]))
    await writeFile(join(repo, 'ignored.txt'), 'not captured')
    const originalIndex = await readFile(join(repo, '.git/index'))
    const originalHead = git('rev-parse', 'HEAD')
    const originalBranch = git('branch', '--show-current')
    const run = (stage: 'start' | 'end') => {
      const result = Bun.spawnSync([
        'sh',
        '-c',
        snapshotCommand(repo, 'refs/ngertiin/checkpoints/' + 'a'.repeat(64) + '/' + stage),
      ])

      if (result.exitCode !== 0) throw new Error(result.stderr.toString())

      return parseSnapshot(result.stdout.toString())
    }
    const start = run('start')

    expect(start.head).toBe(originalHead)
    expect(git('show', start.indexTree! + ':staged.txt')).toBe('staged')
    expect(git('show', start.commit + ':staged.txt')).toBe('unstaged')
    expect(git('ls-tree', '-r', '--name-only', start.commit)).toContain('untracked.bin')
    expect(git('ls-tree', '-r', '--name-only', start.commit)).not.toContain('ignored.txt')
    expect(await readFile(join(repo, '.git/index'))).toEqual(originalIndex)
    expect(git('branch', '--show-current')).toBe(originalBranch)
    await rename(join(repo, 'rename.txt'), join(repo, 'renamed.txt'))
    await writeFile(join(repo, 'staged.txt'), 'agent\n')
    git('add', 'staged.txt', 'rename.txt', 'renamed.txt')
    git('commit', '-qm', 'agent committed')
    const committedHead = git('rev-parse', 'HEAD')
    const postIndex = await readFile(join(repo, '.git/index'))
    const end = run('end')

    expect(end.head).toBe(committedHead)
    expect(git('diff', '--name-status', '-M', start.commit, end.commit)).toContain(
      'R100\trename.txt\trenamed.txt',
    )
    expect(git('diff', '--name-status', start.commit, end.commit)).toContain('M\tstaged.txt')
    expect(await readFile(join(repo, '.git/index'))).toEqual(postIndex)
    expect(git('rev-parse', 'HEAD')).toBe(committedHead)
    expect(run('start').commit).toBe(start.commit)
    expect(git('cat-file', '-t', start.indexTree!)).toBe('tree')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
