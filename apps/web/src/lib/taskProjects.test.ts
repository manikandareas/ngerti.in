import assert from 'node:assert/strict'
import { test } from 'node:test'

import { setStorageAccount } from '../app/accountStorage.ts'

import {
  addProject,
  addedProjects,
  nextTaskProject,
  pickNextTaskAgent,
  startNextTaskIn,
  takeNextTaskWorkspace,
} from './taskProjects.ts'

const folder = '/Users/me/project-alpha'

test("an agent picked on this computer keeps the next task's project and its folder", () => {
  startNextTaskIn('team-1', folder)
  pickNextTaskAgent('team-1', true)

  assert.equal(nextTaskProject('team-1'), folder)
  assert.deepEqual(takeNextTaskWorkspace('team-1', true), { kind: 'folder', path: folder })
})

test('an agent picked on another computer starts a plain task; the folder never reaches it', () => {
  startNextTaskIn('team-1', folder)
  pickNextTaskAgent('team-1', false)

  assert.equal(nextTaskProject('team-1'), null)
  // That computer's agent is a computer agent too: with the project still set it would get
  // this computer's folder path.
  assert.equal(takeNextTaskWorkspace('team-1', false), undefined)
})

test('folders and pending selection are isolated between accounts on the same Team', () => {
  try {
    setStorageAccount('account-one@local')
    addProject('shared-team', folder)
    startNextTaskIn('shared-team', folder)
    setStorageAccount('account-two@local')
    assert.deepEqual(addedProjects('shared-team'), [])
    assert.equal(nextTaskProject('shared-team'), null)
    setStorageAccount('account-one@local')
    assert.deepEqual(addedProjects('shared-team'), [folder])
    assert.equal(nextTaskProject('shared-team'), folder)
  } finally {
    setStorageAccount(null)
  }
})

test('without a project, or in another team, a pick changes nothing', () => {
  startNextTaskIn('team-1', null)
  pickNextTaskAgent('team-1', false)
  pickNextTaskAgent('team-1', true)
  assert.equal(nextTaskProject('team-1'), null)

  startNextTaskIn('team-1', folder)
  pickNextTaskAgent('team-2', false)
  pickNextTaskAgent(undefined, false)
  assert.equal(nextTaskProject('team-1'), folder)
})

test('a clone lands in a folder named after the repository', async () => {
  const { cloneFolderName } = await import('./taskProjects.ts')

  assert.equal(cloneFolderName('https://github.com/owner/repo.git'), 'repo')
  assert.equal(cloneFolderName('git@github.com:owner/repo.git'), 'repo')
  assert.equal(cloneFolderName(' /local/path/repo/ '), 'repo')
  assert.equal(cloneFolderName(''), '')
})
