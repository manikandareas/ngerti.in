import { expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { gitMutationInput, mutationCommand } from './git-mutations'
import { gitStateCommand } from './git-state'

const sh = (cwd: string, command: string) => execFileSync('/bin/bash', ['-c', command], { cwd }).toString()

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'git-commit-'))

  sh(dir, 'git init -q -b main && git config user.email t@example.test && git config user.name T')
  writeFileSync(join(dir, 'kept.txt'), 'a\n')
  writeFileSync(join(dir, 'gone.txt'), 'a\n')
  sh(dir, 'git add -A && git commit -qm init')
  writeFileSync(join(dir, 'kept.txt'), 'b\n')
  writeFileSync(join(dir, 'new.txt'), 'n\n')
  unlinkSync(join(dir, 'gone.txt'))

  return dir
}

function commit(dir: string, fields: Record<string, unknown>) {
  const expectedRevision = sh(dir, gitStateCommand).split('\n')[0]
  const input = gitMutationInput.parse({
    action: 'commit',
    operationId: crypto.randomUUID(),
    expectedRevision,
    message: 'Change files',
    ...fields,
  })

  sh(dir, mutationCommand({ path: dir }, input))
}

test('commits every change, including new and deleted files', () => {
  const dir = repo()

  commit(dir, { all: true })
  expect(sh(dir, 'git status --porcelain')).toBe('')
  expect(sh(dir, 'git show --name-status --format= HEAD').trim().split('\n').sort()).toEqual([
    'A\tnew.txt',
    'D\tgone.txt',
    'M\tkept.txt',
  ])
  rmSync(dir, { recursive: true })
})

test('commits only the chosen paths and leaves the rest uncommitted', () => {
  const dir = repo()

  commit(dir, { paths: ['new.txt', 'gone.txt'] })
  expect(sh(dir, 'git status --porcelain').trim()).toBe('M kept.txt')
  rmSync(dir, { recursive: true })
})

test('commits on a new branch', () => {
  const dir = repo()

  commit(dir, { all: true, newBranch: 'feat/x' })
  expect(sh(dir, 'git branch --show-current').trim()).toBe('feat/x')
  expect(sh(dir, 'git rev-list --count main..feat/x').trim()).toBe('1')
  rmSync(dir, { recursive: true })
})
