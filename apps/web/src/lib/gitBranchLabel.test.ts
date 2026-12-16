import assert from 'node:assert/strict'
import { test } from 'node:test'

import { gitBranchLabel, gitPushTarget, parseGitBranch } from './gitBranchLabel.ts'

test('shortens a tracking branch header', () => {
  assert.equal(gitBranchLabel('main'), 'main')
  assert.equal(gitBranchLabel('main...origin/main'), 'main')
  assert.equal(gitBranchLabel('main...origin/main [ahead 6]'), 'main ↑6')
  assert.equal(gitBranchLabel('feat/x...origin/feat/x [ahead 1, behind 2]'), 'feat/x ↑1 ↓2')
  assert.equal(gitBranchLabel('dev...origin/dev [gone]'), 'dev')
})

test('pushes to the tracked remote, or publishes when the branch has no upstream', () => {
  assert.deepEqual(gitPushTarget('main...origin/main [ahead 6]', ['upstream', 'origin']), {
    remote: 'origin',
    action: 'push',
  })
  assert.deepEqual(gitPushTarget('feat/x', ['upstream', 'origin']), {
    remote: 'origin',
    action: 'publish',
  })
  assert.equal(gitPushTarget('feat/x', []), null)
  assert.equal(parseGitBranch('main...origin/main [behind 2]').behind, 2)
})
