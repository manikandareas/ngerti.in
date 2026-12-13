import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { retentionCommand } from './retention-command'
import type { RetainedRepository } from './retention-command'

const git = (path: string, ...args: string[]) => {
  const r = Bun.spawnSync(['git', '-C', path, ...args])

  if (r.exitCode) throw new Error(r.stderr.toString())

  return r.stdout.toString().trimEnd()
}

test('only clean, merged and registered worktrees can be removed and recreated, preserving branches', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'ngertiin-retention-')))

  try {
    const projectRoot = join(home, 'source')
    const root = join(home, '.ngertiin/project-worktrees/project/workspace')
    const repos = await Promise.all(
      ['apps/web', 'services/api'].map(async (relativePath) => {
        const sourcePath = join(projectRoot, relativePath)
        const path = join(root, relativePath)

        await mkdir(sourcePath, { recursive: true })
        git(sourcePath, 'init', '-q', '-b', 'main')
        git(sourcePath, 'config', 'user.name', 'Retention Test')
        git(sourcePath, 'config', 'user.email', 'retention@example.test')
        await writeFile(join(sourcePath, 'file.txt'), 'base')
        await writeFile(join(sourcePath, '.gitignore'), 'ignored.txt\n')
        git(sourcePath, 'add', '-A')
        git(sourcePath, 'commit', '-qm', 'base')
        await mkdir(join(path, '..'), { recursive: true })
        git(sourcePath, 'worktree', 'add', '-b', 'fixture', path)

        return {
          sourcePath,
          path,
          relativePath,
          commonDir: join(sourcePath, '.git'),
          branch: 'fixture',
          commit: git(path, 'rev-parse', 'HEAD'),
        }
      }),
    )
    const run = (mode: 'preview' | 'remove' | 'recreate', rows: RetainedRepository[] = repos) => {
      const r = Bun.spawnSync(
        [
          'sh',
          '-c',
          retentionCommand({
            root,
            projectRoot,
            projectId: 'project',
            workspaceId: 'workspace',
            mode,
            repos: rows,
          }),
        ],
        { env: { ...process.env, HOME: home } },
      )

      return { exit: r.exitCode, data: JSON.parse(r.stdout.toString()) }
    }

    expect(run('preview').data.eligible).toBe(true)
    await writeFile(join(repos[0]!.path, 'ignored.txt'), 'precious')
    expect(run('preview').data.reason).toContain('ignored')
    expect(run('remove').exit).not.toBe(0)
    expect(await readFile(join(repos[0]!.path, 'ignored.txt'), 'utf8')).toBe('precious')
    await rm(join(repos[0]!.path, 'ignored.txt'))
    await writeFile(join(root, 'outside.txt'), 'outside')
    expect(run('preview').data.reason).toContain('outside')
    expect(run('remove').exit).not.toBe(0)
    expect(await readFile(join(root, 'outside.txt'), 'utf8')).toBe('outside')
    await rm(join(root, 'outside.txt'))
    await writeFile(join(repos[1]!.path, 'file.txt'), 'new')
    expect(run('preview').data.eligible).toBe(false)
    git(repos[1]!.path, 'add', 'file.txt')
    git(repos[1]!.path, 'commit', '-qm', 'new')
    expect(run('preview').data.eligible).toBe(false)
    git(repos[1]!.sourcePath, 'merge', '--ff-only', 'fixture')
    repos[1]!.commit = git(repos[1]!.path, 'rev-parse', 'HEAD')
    git(repos[1]!.path, 'update-index', '--assume-unchanged', 'file.txt')
    expect(run('preview').data.reason).toContain('Index hides')
    git(repos[1]!.path, 'update-index', '--no-assume-unchanged', 'file.txt')
    expect(run('remove', [{ ...repos[0]!, commit: '0'.repeat(40) }, repos[1]!]).exit).not.toBe(0)
    expect(run('preview').data.eligible).toBe(true)
    expect(run('remove').exit).toBe(0)
    expect(await stat(root).catch(() => null)).toBeNull()
    for (const repo of repos)
      expect(git(repo.sourcePath, 'rev-parse', 'refs/heads/fixture')).toBe(repo.commit)
    expect(run('recreate').exit).toBe(0)
    expect(await readFile(join(repos[1]!.path, 'file.txt'), 'utf8')).toBe('new')
    // A known partial layout can be reconstructed without touching surviving files.
    git(repos[0]!.sourcePath, 'worktree', 'remove', repos[0]!.path)
    await writeFile(join(repos[1]!.path, 'ignored.txt'), 'preserve')
    expect(run('recreate').exit).toBe(0)
    expect(await readFile(join(repos[1]!.path, 'ignored.txt'), 'utf8')).toBe('preserve')
    expect(git(repos[0]!.path, 'rev-parse', 'HEAD')).toBe(repos[0]!.commit)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}, 90_000)
