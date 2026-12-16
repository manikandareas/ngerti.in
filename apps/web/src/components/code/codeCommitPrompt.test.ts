import assert from 'node:assert/strict'
import { test } from 'node:test'

import { agentCommitPrompt } from './codeCommitPrompt.ts'

test('asks the agent for exactly the chosen commit', () => {
  assert.equal(
    agentCommitPrompt(null, '', false),
    'Commit all current changes, including new and deleted files. Write a concise commit message that describes the change.',
  )
  assert.equal(
    agentCommitPrompt(['a.ts'], 'feat/x', true),
    'Create and switch to a new branch named `feat/x`. Commit only these files: `a.ts`. Write a concise commit message that describes the change. Then push the branch to its remote.',
  )
})
