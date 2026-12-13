import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { connectComputers, startWorkspaceTasks } from './project-workspace-ssh-fixture'

export async function moveAcrossComputers(computers: Awaited<ReturnType<typeof connectComputers>>) {
  const started = await startWorkspaceTasks(computers)
  const {
    teamId,
    remote,
    request,
    ok,
    user,
    mac,
    linux,
    macRuntime,
    linuxRuntime,
    route,
    workspace,
    readRemote,
    remoteExists,
    fixturePath,
    macRoot,
    linuxRoot,
    m,
    l,
    one,
    macCwd,
    linuxOtherCwd,
    checkpoint,
    macRun,
  } = started

  const { connectDb, db, closeDb } = await import('../apps/server/src/lib/db')
  const { liveAttachment } = await import('../apps/server/src/lib/agent/db/shared')

  await connectDb()
  try {
    const filter = { sessionId: one.id, userId: user.id, teamId }
    const original = await db().collection('agent_conversations').findOne(filter)
    const nativeBefore = liveAttachment(original as never)?.openabSessionId

    assert.ok(nativeBefore)
    const preview = await ok(
      route(one.id) + '/runtime-move?runtimeId=' + encodeURIComponent(linuxRuntime),
    )

    assert.ok(preview.projectDestination.projects.some((p: any) => p.id === l.id))
    assert.ok(!preview.projectDestination.projects.some((p: any) => p.id === m.id))
    assert.equal(
      (await request(route(one.id) + '/runtime', { runtimeId: linuxRuntime })).status,
      409,
    )
    assert.equal(
      (
        await request(route(one.id) + '/runtime', {
          runtimeId: linuxRuntime,
          projectMove: {
            operationId: randomUUID(),
            projectId: m.id,
            selection: { mode: 'worktree' },
          },
        })
      ).status,
      409,
    )
    const move = {
      runtimeId: linuxRuntime,
      projectMove: { operationId: randomUUID(), projectId: l.id, selection: { mode: 'worktree' } },
    }
    const moved = await ok(route(one.id) + '/runtime', move)

    assert.equal(moved.workspace.computer.deviceId, linux.deviceId)
    assert.equal(moved.workspace.projectId, l.id)
    const linuxCwd = moved.workspace.path

    assert.ok(linuxCwd.startsWith(remote + '/home/.ngertiin/project-worktrees/'))
    assert.notEqual(linuxCwd, linuxOtherCwd)
    assert.equal(readRemote(linuxCwd + '/base.txt'), 'linux root\n')
    assert.equal(remoteExists(linuxCwd + '/interactive.txt'), false)
    // A stale editor may know a revision that happens to match the new file.
    // Its original Computer/workspace receipt must still fence every mutation.
    const staleBinding = {
      path: macCwd,
      workspaceId: original?.workspace?.workspaceId,
      computer: mac,
    }
    const currentBinding = {
      path: linuxCwd,
      workspaceId: moved.workspace.workspaceId,
      computer: linux,
    }
    const currentFile = await ok(
      workspace(one.id) +
        '/file?' +
        new URLSearchParams({
          path: 'base.txt',
          expectedWorkspace: JSON.stringify(currentBinding),
        }),
    )
    const staleRead = await request(
      workspace(one.id) +
        '/file?' +
        new URLSearchParams({ path: 'base.txt', expectedWorkspace: JSON.stringify(staleBinding) }),
    )

    assert.equal(staleRead.status, 409)
    assert.equal(staleRead.data.error.code, 'project_workspace_changed')
    for (const [endpoint, input] of [
      [
        'file',
        {
          operationId: randomUUID(),
          path: 'base.txt',
          expectedRevision: currentFile.revision,
          text: 'must not write\n',
          expectedWorkspace: staleBinding,
        },
      ],
      [
        'git',
        {
          operationId: randomUUID(),
          action: 'stage',
          paths: ['base.txt'],
          expectedWorkspace: staleBinding,
        },
      ],
      [
        'action',
        { operationId: randomUUID(), actionId: 'stale-action', expectedWorkspace: staleBinding },
      ],
    ] as const) {
      const rejected = await request(workspace(one.id) + '/' + endpoint, input)

      assert.equal(rejected.status, 409)
      assert.equal(rejected.data.error.code, 'project_workspace_changed')
    }
    assert.equal(readRemote(linuxCwd + '/base.txt'), 'linux root\n')
    console.log(
      'Stale Mac workspace binding cannot read or mutate the new Linux checkout, even with its exact current file revision.',
    )

    assert.equal((await ok(route(one.id) + '/runtime', move)).workspace.path, linuxCwd)
    const oldDiff = await ok(
      workspace(one.id) + '/diff?mode=run&runId=' + macRun.id + '&path=interactive.txt',
    )

    assert.ok(oldDiff.patch.includes('+fixture interactive edit'))
    assert.equal(
      (
        await request(workspace(one.id) + '/restore-preview', {
          source: 'run',
          runId: macRun.id,
          stage: 'start',
        })
      ).status,
      409,
    )
    const afterMove = await db().collection('agent_conversations').findOne(filter)

    assert.equal(afterMove?.workspaceHistory?.length, 1)
    assert.equal(afterMove?.workspaceHistory?.[0]?.workspace?.path, macCwd)
    assert.equal(liveAttachment(afterMove as never), null)
    const follow = {
      id: one.id,
      streamId: randomUUID(),
      teamId,
      runtimeId: linuxRuntime,
      agentRuntime: 'claude-code',
      messages: [
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Remote follow-up on the same Task' }],
        },
      ],
    }
    const answer = await request('/agent/chat', follow)

    assert.equal(answer.status, 200)
    assert.ok(
      String(answer.data).includes('Fixture interactive result.'),
      String(answer.data).slice(-1400),
    )
    const remoteRun = await checkpoint(one.id, follow.streamId)

    assert.equal(readRemote(linuxCwd + '/interactive.txt'), 'fixture interactive edit\n')
    assert.ok(
      (
        await ok(
          workspace(one.id) + '/diff?mode=run&runId=' + remoteRun.id + '&path=interactive.txt',
        )
      ).patch.includes('+fixture interactive edit'),
    )
    const current = await db().collection('agent_conversations').findOne(filter),
      nativeAfter = liveAttachment(current as never)?.openabSessionId

    assert.ok(nativeAfter)
    assert.notEqual(nativeAfter, nativeBefore)
    const detail = await ok(route(one.id))

    assert.equal(
      detail.messages.filter((x: any) => x.role === 'user' && x.id === one.messages[0].id).length,
      1,
    )
    assert.equal(
      detail.messages.filter((x: any) => x.role === 'user' && x.id === follow.messages[0].id)
        .length,
      1,
    )
    assert.equal(
      await readFile(resolve(macCwd, 'interactive.txt'), 'utf8'),
      'fixture interactive edit\n',
    )
    assert.equal(remoteExists(linuxRoot + '/interactive.txt'), false)
    assert.equal(readRemote(linuxOtherCwd + '/remote-only.txt'), 'independent Linux checkout\n')
    await writeFile(
      fixturePath,
      JSON.stringify({
        sessionId: one.id,
        macProject: m.id,
        linuxProject: l.id,
        macRuntime,
        linuxRuntime,
        macCwd,
        linuxCwd,
        linuxOtherCwd,
        macRoot,
        linuxRoot,
        macRunId: macRun.id,
        linuxRunId: remoteRun.id,
        macProjectName: m.name,
        linuxProjectName: l.name,
      }),
    )
    console.log(
      'Explicit Mac → SSH Linux move preserved history and old checkpoint; a new actual ACP fixture session attached to the remote worktree, produced a new diff, and left the independent Linux worktree unchanged.',
    )
  } finally {
    await closeDb()
  }
}
