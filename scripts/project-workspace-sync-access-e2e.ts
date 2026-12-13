// Two verified sessions of one test account, a separate teammate, actual Mongo
// change streams and manager grants on a disposable, tunneled Computer.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { prepareSharedAccess } from './project-workspace-sync-fixture'

const { root, ownerToken, teamId, request, ok, owner, second, member, eventual, follow } =
  await prepareSharedAccess()

const firstStream = await follow(ownerToken),
  secondStream = await follow(second.token),
  memberStream = await follow(member.token)
const deviceId = 'project-e2e-move-one',
  runtimeId = `local_${owner.id}_${deviceId}_codex`
const sharePath = '/agent/devices/' + deviceId + '/share'
const original = await ok(ownerToken, sharePath)
const count = (s: typeof firstStream) => s.events.filter((e) => e.projectRegistry === true).length
const conversation = (s: typeof firstStream, sid: string) =>
  s.events.some((e) => e.sessionId === sid && e.workspaceChanged === true)
const makeTask = async (token: string, project: any, label: string) => {
  const sid = randomUUID(),
    route = '/agent/conversations/' + sid

  await ok(token, '/agent/chat', {
    id: sid,
    streamId: randomUUID(),
    teamId,
    runtimeId,
    workspace: {
      kind: 'folder',
      projectId: project.id,
      path: project.rootPath,
      selection: { mode: 'root' },
    },
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: label }] }],
  })
  const task = await eventual(
    async () => {
      const t = await ok(token, route)
      const queue = await ok(token, route + '/queue')

      for (const m of queue.messages)
        if (m.mine) await ok(token, route + '/queue/' + m.id, undefined, 'DELETE')

      return t
    },
    (t) => t.workspace?.state === 'ready' && !t.activeRun,
    30000,
  )

  assert.equal(task.workspace.projectId, project.id)

  return { sid, route, task }
}

try {
  await Bun.sleep(900)
  const folder = resolve(root, 'folders', 'sync-owner-' + randomUUID()),
    memberFolder = resolve(root, 'folders', 'sync-member-' + randomUUID())

  await mkdir(folder, { recursive: true })
  await mkdir(memberFolder, { recursive: true })
  await writeFile(resolve(folder, 'owner.txt'), 'owner bytes\n')
  await writeFile(resolve(memberFolder, 'member.txt'), 'member bytes\n')
  const project = await ok(
    ownerToken,
    '/agent/projects',
    { deviceId, rootPath: folder, name: 'Sync E2E ' + randomUUID().slice(0, 8) },
    'POST',
    201,
  )

  await eventual(
    async () => [count(firstStream), count(secondStream)],
    (x) => x.every((n) => n === 1),
    5000,
  )
  await Bun.sleep(300)
  assert.equal(count(memberStream), 0, 'private owner registry cannot leak to teammate')
  assert.ok(firstStream.events.some((e) => JSON.stringify(e) === '{"projectRegistry":true}'))
  assert.equal((await request(member.token, '/agent/projects/' + project.id)).status, 404)
  assert.equal(
    (await ok(member.token, '/agent/projects')).some((p: any) => p.id === project.id),
    false,
  )
  const label = 'Sync task ' + randomUUID().slice(0, 8)
  const task = await makeTask(ownerToken, project, label)

  await eventual(
    async () => [conversation(firstStream, task.sid), conversation(secondStream, task.sid)],
    (x) => x.every(Boolean),
    5000,
  )
  assert.equal(conversation(memberStream, task.sid), false)
  secondStream.events.length = 0
  firstStream.events.length = 0
  await ok(ownerToken, task.route + '/project-organization', { projectId: null }, 'PATCH')
  await eventual(async () => conversation(secondStream, task.sid), Boolean, 5000)
  assert.equal((await ok(second.token, task.route)).workspace.projectId, undefined)
  await ok(ownerToken, task.route + '/project-organization', { projectId: project.id }, 'PATCH')
  assert.equal((await ok(second.token, task.route)).workspace.projectId, project.id)
  await writeFile(
    resolve(root, 'sync-ui-fixture.json'),
    JSON.stringify({
      projectId: project.id,
      projectName: project.name,
      sessionId: task.sid,
      label,
      folder,
      memberId: member.user.id,
    }),
  )
  console.log(
    'Actual Mongo change stream: same-account sessions received owner-only Project registry hints and task organization changes; a teammate received neither private hint nor registry record.',
  )
  const share = await ok(
    ownerToken,
    sharePath,
    { level: 'full', everyone: false, userIds: [member.user.id], managerIds: [member.user.id] },
    'PUT',
  )

  assert.ok(share.managerIds.includes(member.user.id))
  const memberRegistryBefore = count(memberStream),
    ownerRegistryBefore = count(firstStream)
  const memberProject = await ok(
    member.token,
    '/agent/projects',
    { deviceId, rootPath: memberFolder, name: 'Shared computer fixture' },
    'POST',
    201,
  )

  await eventual(
    async () => count(memberStream),
    (n) => n === memberRegistryBefore + 1,
    5000,
  )
  await Bun.sleep(300)
  assert.equal(
    count(firstStream),
    ownerRegistryBefore,
    'different project owner must not leak hints',
  )
  assert.equal((await request(ownerToken, '/agent/projects/' + memberProject.id)).status, 404)
  const mt = await makeTask(
    member.token,
    memberProject,
    'Grant fixture ' + randomUUID().slice(0, 8),
  )
  const ws = mt.route + '/project-workspace'
  const before = await ok(member.token, ws + '/file?path=member.txt')

  assert.equal(before.text, 'member bytes\n')
  const input = {
    operationId: randomUUID(),
    path: 'member.txt',
    expectedRevision: before.revision,
    text: 'before revocation\n',
  }

  await ok(member.token, ws + '/file', input)
  assert.equal(await readFile(resolve(memberFolder, 'member.txt'), 'utf8'), input.text)
  await ok(
    ownerToken,
    sharePath,
    { level: 'full', everyone: false, userIds: [member.user.id], managerIds: [] },
    'PUT',
  )
  const denied = await request(member.token, ws + '/file?path=member.txt')

  assert.ok([403, 404].includes(denied.status), JSON.stringify(denied.data))
  const write = await request(member.token, ws + '/file', {
    operationId: randomUUID(),
    path: 'member.txt',
    expectedRevision: null,
    text: 'forbidden\n',
  })

  assert.ok([403, 404].includes(write.status), JSON.stringify(write.data))
  assert.equal(await readFile(resolve(memberFolder, 'member.txt'), 'utf8'), input.text)
  assert.ok(
    [403, 404].includes(
      (
        await request(member.token, '/agent/projects', {
          deviceId,
          rootPath: memberFolder,
          name: 'Forbidden',
        })
      ).status,
    ),
  )
  assert.equal(
    (await ok(member.token, '/agent/projects/' + memberProject.id)).id,
    memberProject.id,
    'history remains visible to project owner',
  )
  await ok(
    ownerToken,
    sharePath,
    { level: 'full', everyone: false, userIds: [member.user.id], managerIds: [member.user.id] },
    'PUT',
  )
  assert.equal((await ok(member.token, ws + '/file?path=member.txt')).text, input.text)
  await ok(
    ownerToken,
    sharePath,
    { level: 'off', everyone: false, userIds: [], managerIds: [] },
    'PUT',
  )
  assert.ok([403, 404].includes((await request(member.token, ws + '/file?path=member.txt')).status))
  assert.equal(
    (
      await ok(
        ownerToken,
        '/agent/conversations/' + task.sid + '/project-workspace/file?path=owner.txt',
      )
    ).text,
    'owner bytes\n',
  )
  console.log(
    'Actual manager grant: teammate could create a private Project and edit its real file; manager removal (even with use retained) immediately refused host reads/writes/new registry binding, preserved history, restored only after re-grant, and full revocation did not affect the owner.',
  )
} finally {
  await ok(
    ownerToken,
    sharePath,
    { ...original.share, managerIds: original.managerIds },
    'PUT',
  ).catch(() => {})
  await Promise.all([firstStream.stop(), secondStream.stop(), memberStream.stop()])
}
