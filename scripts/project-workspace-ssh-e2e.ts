// The macOS and SSH Linux fixtures execute actual Git and workspace operations.
// Both ACP peers are synthetic and make no model requests.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { connectComputers } from './project-workspace-ssh-fixture'
import { moveAcrossComputers } from './project-workspace-ssh-move'

const computers = await connectComputers()
const { mode, request, workspace, fixturePath, ok, route, readRemote } = computers

if (mode === 'start') {
  await moveAcrossComputers(computers)
} else if (mode === 'offline') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))
  const no = await request(workspace(f.sessionId) + '/file?path=base.txt')

  assert.equal(no.status, 409, JSON.stringify(no.data))
  assert.equal(no.data.error.code, 'project_computer_unavailable')
  const old = await ok(
    workspace(f.sessionId) + '/diff?mode=run&runId=' + f.macRunId + '&path=interactive.txt',
  )

  assert.ok(old.patch.includes('+fixture interactive edit'))
  assert.equal((await ok(route(f.sessionId))).workspace.path, f.linuxCwd)
  console.log(
    'Linux fixture tunnel offline: remote file read refused, no fallback or binding change; old Mac run remains reviewable.',
  )
} else if (mode === 'reconnected') {
  const f = JSON.parse(await readFile(fixturePath, 'utf8'))
  const r = await ok(workspace(f.sessionId) + '/file?path=base.txt')

  assert.equal(r.text, 'linux root\n')
  assert.equal(readRemote(f.linuxCwd + '/interactive.txt'), 'fixture interactive edit\n')
  assert.ok(
    (
      await ok(
        workspace(f.sessionId) + '/diff?mode=run&runId=' + f.linuxRunId + '&path=interactive.txt',
      )
    ).patch.includes('+fixture interactive edit'),
  )
  console.log(
    'Actual SSH tunnel reconnected: same remote checkout and historical Git checkpoint remained readable without creating another workspace.',
  )
} else throw new Error('Use start, offline or reconnected')
