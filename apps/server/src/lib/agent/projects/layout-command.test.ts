import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile, chmod, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { layoutCommand } from './layout-command'
import { sortedRepositoryFolders } from './repositories'

const git = (path: string, ...args: string[]) => {
  const r = Bun.spawnSync(['git', '-C', path, ...args])

  if (r.exitCode) throw new Error(r.stderr.toString())

  return r.stdout.toString().trimEnd()
}

test('repository paths reject overlapping or case-equivalent selections', () => {
  expect(() => sortedRepositoryFolders(['a', 'a-b', 'a/c'])).toThrow('non-overlapping')
  expect(() => sortedRepositoryFolders(['A', 'a'])).toThrow('non-overlapping')
  expect(sortedRepositoryFolders(['services/api', 'apps/web'])).toEqual([
    'apps/web',
    'services/api',
  ])
})
// Three real two-repository checkouts and their cleanup can exceed 20s on a busy Mac.
test('layout preserves relative paths, compensates only clean created worktrees, and keeps unknown/dirty effects', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'ngertiin-layout-')))

  try {
    const sources = await Promise.all(
      ['apps/web', 'services/api'].map(async (relativePath) => {
        const sourcePath = join(home, 'source', relativePath)

        await mkdir(sourcePath, { recursive: true })
        git(sourcePath, 'init', '-q', '-b', 'main')
        git(sourcePath, 'config', 'user.name', 'Layout Test')
        git(sourcePath, 'config', 'user.email', 'layout@example.test')
        await writeFile(join(sourcePath, 'file.txt'), relativePath)
        await writeFile(join(sourcePath, '.gitignore'), 'ignored.txt\n')
        git(sourcePath, 'add', '-A')
        git(sourcePath, 'commit', '-qm', 'base')

        return {
          relativePath,
          sourcePath,
          commonDir: join(sourcePath, '.git'),
          baseCommit: git(sourcePath, 'rev-parse', 'HEAD'),
        }
      }),
    )
    const target = (id: string) => join(home, '.ngertiin/project-worktrees/project', id)
    const run = (id: string, branch: string) => {
      const path = target(id)

      return Bun.spawnSync(
        [
          'sh',
          '-c',
          layoutCommand(
            path,
            sources.map((row) => ({ ...row, path: join(path, row.relativePath), branch })),
          ),
        ],
        { env: { ...process.env, HOME: home } },
      )
    }
    const good = run('good', 'fixture-good')

    if (good.exitCode) throw new Error(String(good.exitCode) + ':' + good.stderr.toString('utf8'))
    expect(await readFile(join(target('good'), 'apps/web/file.txt'), 'utf8')).toBe('apps/web')
    expect(await readFile(join(target('good'), 'services/api/file.txt'), 'utf8')).toBe(
      'services/api',
    )
    const hook = join(sources[1]!.commonDir, 'hooks/post-checkout')

    await writeFile(hook, '#!/bin/sh\nexit 1\n')
    await chmod(hook, 0o755)
    expect(run('compensated', 'fixture-compensated').exitCode).toBe(31)
    expect(await stat(target('compensated')).catch(() => null)).toBeNull()
    expect(git(sources[0]!.sourcePath, 'rev-parse', 'refs/heads/fixture-compensated')).toBe(
      sources[0]!.baseCommit,
    )
    expect(git(sources[0]!.sourcePath, 'worktree', 'list')).not.toContain('compensated')
    await writeFile(hook, '#!/bin/sh\nprintf precious > ignored.txt\nexit 1\n')
    expect(run('partial', 'fixture-partial').exitCode).toBe(32)
    expect(await readFile(join(target('partial'), 'services/api/ignored.txt'), 'utf8')).toBe(
      'precious',
    )
    expect(await stat(join(target('partial'), 'apps/web')).catch(() => null)).toBeNull()
    for (const row of sources) {
      expect(git(row.sourcePath, 'branch', '--show-current')).toBe('main')
      expect(git(row.sourcePath, 'status', '--porcelain')).toBe('')
    }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}, 60_000)
