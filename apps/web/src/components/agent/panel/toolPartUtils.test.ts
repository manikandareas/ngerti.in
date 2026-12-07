import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isCommandTool } from './toolPartUtils.ts'

import type { ToolPart } from './parts.ts'

test('command display accepts provider tool-name casing', () => {
  const part: ToolPart = {
    type: 'tool',
    toolName: 'Read',
    toolCallId: 'read',
    state: 'output-available',
  }

  assert.equal(isCommandTool({ ...part, toolName: 'Bash', input: { command: 'pwd' } }), true)
})
