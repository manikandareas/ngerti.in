import assert from 'node:assert/strict'
import test from 'node:test'

import { resumeWorkspaceLocalSetup, workspaceLocalSetup } from './workspace-local-setup.ts'

test('the desktop setup UI uses the native worker for each existing operation', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const calls: unknown[] = []
  const teamId = '0123456789abcdef01234567'
  const reviewed = [{ relPath: 'notes.md', realPath: '/fixture/notes.md' }]

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { ngertiinDesktop: { localSetup: async (action: unknown) => { calls.push(action);

 return {} } } },
  })
  try {
    resumeWorkspaceLocalSetup()
    resumeWorkspaceLocalSetup()
    await workspaceLocalSetup.localSetupStatus(teamId)
    await workspaceLocalSetup.localSetupSync(teamId)
    await workspaceLocalSetup.localSetupSetAutoSync(teamId, true)
    await workspaceLocalSetup.localSetupSetFolders(teamId, ['/fixture/skills'])
    await workspaceLocalSetup.localSetupApproveLinks(teamId, 'demo', reviewed)
    await workspaceLocalSetup.localSetupSources(teamId)
    assert.deepEqual(calls, [
      { action: 'resume', teamId: undefined },
      { action: 'status', teamId },
      { action: 'sync', teamId },
      { action: 'auto-sync', teamId, enabled: true },
      { action: 'folders', teamId, folders: ['/fixture/skills'] },
      { action: 'approve-links', teamId, name: 'demo', reviewed },
      { action: 'sources', teamId },
    ])
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
