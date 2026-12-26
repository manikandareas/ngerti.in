import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { useGitCheckout } from '@/lib/test/doubles/git-checkout'

import { projectGitDiff } from './git-read'

const dir = mkdtempSync(join(tmpdir(), 'git-read-'))
const git = (...args: string[]) => execFileSync('/usr/bin/git', args, { cwd: dir }).toString()

useGitCheckout({
  requireGitCheckout: () => Promise.resolve({ checkout: { path: dir } }),
  runGit: (_scope, _checkout, args) =>
    Promise.resolve({ exitCode: 0, stdout: git(...args), stderr: '' }),
})

test('a Task shows its commits and what is not committed yet; without a base only the latter', async () => {
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@example.test')
  git('config', 'user.name', 'T')
  writeFileSync(join(dir, 'edited.txt'), 'a\n')
  git('add', '-A')
  git('commit', '-qm', 'base')
  const baseRef = git('rev-parse', 'HEAD').trim()

  writeFileSync(join(dir, 'committed.txt'), 'a\n')
  git('add', '-A')
  git('commit', '-qm', 'work')
  writeFileSync(join(dir, 'edited.txt'), 'b\n')
  writeFileSync(join(dir, 'untracked.txt'), 'a\n')
  const paths = async (input: { baseRef?: string }) => {
    const diff = await projectGitDiff({} as never, 's', { mode: 'task', ...input } as never)

    return 'files' in diff ? diff.files.map(({ path }) => path) : []
  }

  expect(await paths({ baseRef })).toEqual(['committed.txt', 'edited.txt', 'untracked.txt'])
  expect(await paths({})).toEqual(['edited.txt', 'untracked.txt'])
  rmSync(dir, { recursive: true })
})
