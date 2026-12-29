import { expect, test } from 'bun:test'

import { parseSessionConfigOptions } from './session-config-options'
import { previewSessionPrincipalChanged, turnDefaults, workspaceDirectory } from './session-context'

test('the Pi chat shortcut stays bound to exactly one DM across session reuse', () => {
  const runtime = { env: { NGERTIIN_BOT_DM: 'a' } }
  const current = { userId: 'owner', runtime }

  expect(previewSessionPrincipalChanged(current, 'owner', runtime)).toBe(false)
  expect(previewSessionPrincipalChanged(current, 'owner', { env: { NGERTIIN_BOT_DM: 'b' } })).toBe(
    true,
  )
  expect(previewSessionPrincipalChanged(current, 'owner', { env: {} })).toBe(true)
  expect(
    previewSessionPrincipalChanged({ userId: 'owner', runtime: { env: {} } }, 'owner', {
      env: { NGERTIIN_BOT_WORK: 'work' },
    }),
  ).toBe(true)
})

test('a turn sends the settings stored now, not those the session opened with', () => {
  const session = { runtime: { defaults: { model: 'sol', effort: 'low' } } }
  // Switched to luna in the chat after the session opened; no turn has run since.
  const sessionConfig = parseSessionConfigOptions([
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: 'luna',
      options: [
        { value: 'sol', name: 'Sol' },
        { value: 'luna', name: 'Luna' },
      ],
    },
  ])

  expect(turnDefaults(session, { runtimeDefaults: {}, sessionConfig })).toEqual({ model: 'luna' })
  // No attachment yet: the session's own start settings stand.
  expect(turnDefaults(session, null)).toEqual({ model: 'sol', effort: 'low' })
})

test("a task's folder applies only on the runtime it was picked on", () => {
  const conversation = {
    workspace: { kind: 'folder' as const, path: '/Users/me/infra', runtimeId: 'mac' },
  }

  expect(workspaceDirectory(conversation, 'mac')).toBe('/Users/me/infra')
  // Moved to another computer, or never in a project: the runtime's own folder.
  expect(workspaceDirectory(conversation, 'pod')).toBeUndefined()
  expect(workspaceDirectory({}, 'mac')).toBeUndefined()
})

test('a registered project survives provider swaps, but refuses an unrelated computer', () => {
  const conversation = {
    workspace: {
      kind: 'folder' as const,
      path: '/Users/me/infra',
      runtimeId: 'local_owner_mac',
      projectId: 'project',
      computer: { ownerId: 'owner', deviceId: 'mac' },
    },
  }

  expect(workspaceDirectory(conversation, 'local_owner_mac_codex')).toBe('/Users/me/infra')
  expect(() => workspaceDirectory(conversation, 'local_owner_other_codex')).toThrow()
  expect(() => workspaceDirectory(conversation, 'local_other_mac_codex')).toThrow()
})
