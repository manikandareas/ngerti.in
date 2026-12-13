import { fixtureApi } from './project-workspace-fixture-api'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export async function prepareAttachmentUpload() {
  assert.equal(process.env.MONGODB_URI, 'mongodb://127.0.0.1:32777/?directConnection=true')
  assert.equal(process.env.MONGODB_DB, 'ngertiin_project_e2e')
  const root = resolve('.dev/project-workspace-e2e')
  const token = (await readFile(resolve(root, 'token'), 'utf8')).trim()
  const teamId = (await readFile(resolve(root, 'team-id'), 'utf8')).trim()
  const { request, ok } = fixtureApi(token, teamId, { waitForAttachments: true })
  const account = await ok('/auth/me'),
    user = account.user ?? account

  assert.equal(user.email, 'project-e2e@example.test')
  const computer = { ownerId: user.id, deviceId: 'project-e2e-move-one' }
  const runtimeId = `local_${user.id}_${computer.deviceId}_codex`
  const projectPath = resolve(root, 'folders', 'attachment-' + randomUUID())

  await mkdir(resolve(projectPath, 'assets'), { recursive: true })
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', projectPath, ...args], { encoding: 'utf8' }).trimEnd()

  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Project E2E')
  git('config', 'user.email', 'project-e2e@example.test')
  await writeFile(resolve(projectPath, 'README.md'), 'preserve root\n')
  await writeFile(resolve(projectPath, 'assets/.keep'), '')
  git('add', '-A')
  git('commit', '-qm', 'initial')
  const project = await ok(
    '/agent/projects',
    {
      deviceId: computer.deviceId,
      rootPath: projectPath,
      name: 'Attachment E2E ' + randomUUID().slice(0, 8),
    },
    'POST',
    201,
  )
  const transferPath = '/teams/' + teamId + '/file-transfers'
  const uploads = [
    {
      fileName: 'notes.txt',
      bytes: Buffer.from('project attachment content\n'),
      contentType: 'text/plain',
    },
    {
      fileName: 'sample.bin',
      bytes: Buffer.from([0, 255, 128, 64, 0, 13]),
      contentType: 'application/octet-stream',
    },
  ]
  const created = await ok(
    transferPath,
    {
      direction: 'upload',
      files: uploads.map((file) => ({
        fileName: file.fileName,
        size: file.bytes.length,
        contentType: file.contentType,
      })),
    },
    'POST',
    201,
  )

  for (const source of uploads) {
    const item = created.files.find(
      (file: { fileName: string }) => file.fileName === source.fileName,
    )

    assert.ok(
      item.uploadUrl.startsWith('http://127.0.0.1:32778/'),
      'fixture must not upload to an external store',
    )
    const put = await fetch(item.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': source.contentType },
      body: source.bytes,
    })

    assert.equal(put.status, 200, 'fixture signed PUT')
  }
  const finalized = await ok(transferPath + '/' + created.groupId + '/finalize', {})

  assert.equal(finalized.status, 'ready')
  const part = {
    type: 'transfer-upload',
    groupId: created.groupId,
    status: 'ready',
    files: finalized.files.map((file: any) => ({
      fileName: file.fileName,
      size: file.size,
      status: 'ready',
    })),
  }

  return {
    root,
    teamId,
    request,
    ok,
    computer,
    runtimeId,
    projectPath,
    project,
    uploads,
    created,
    part,
  }
}
