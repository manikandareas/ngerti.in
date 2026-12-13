import assert from 'node:assert/strict'
import { test } from 'node:test'

import { workspaceAgent } from './workspace-agent.ts'
import { atlasErrorInfo } from '../host/atlas/error.ts'

test('message feedback is persisted through the original Team conversation contract; retired deletion remains rejected', async () => {
  const originalFetch = globalThis.fetch
  const teamId = '0123456789abcdef01234567'
  const sessionId = 'session-1'
  const messageId = 'message-1'
  const root = `/_workspace/agent/conversations/${sessionId}`
  const inputs: unknown[] = []

  globalThis.fetch = (async (url, init) => {
    if (init?.method === 'POST') {
      assert.equal(url, `${root}/messages/${messageId}/feedback?teamId=${teamId}`)
      inputs.push(JSON.parse(String(init.body)))

      return Response.json({ ok: true })
    }
    assert.equal(init?.method, 'DELETE')
    assert.equal(url, `${root}?teamId=${teamId}`)

    return Response.json({ error: { code: 'method_not_allowed', message: 'Conversation deletion is disabled' } }, { status: 405 })
  }) as typeof fetch
  try {
    await workspaceAgent.agentSendMessageFeedback({ sessionId, messageId, teamId, rating: 'up' })
    await workspaceAgent.agentSendMessageFeedback({ sessionId, messageId, teamId, rating: 'down', comment: 'Needs a correction' })
    await workspaceAgent.agentSendMessageFeedback({ sessionId, messageId, teamId, rating: null })
    assert.deepEqual(inputs, [{ rating: 'up' }, { rating: 'down', comment: 'Needs a correction' }, { rating: null }])
    await assert.rejects(workspaceAgent.agentDeleteConversation(sessionId, teamId), (error) =>
      atlasErrorInfo(error).code === 'method_not_allowed',
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('legacy Plans remain readable while retired writes return the Inbox guidance', async () => {
  const originalFetch = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const plan = { id: '2', title: 'Historical plan' }
  const page = { plans: [plan], nextCursor: null, hasMore: false }
  const policy = { requesterApprovalRequired: true, minimumOtherApprovals: 0 }
  const calls: string[] = []

  globalThis.fetch = (async (url, init) => {
    calls.push(`${init?.method} ${url}`)
    if (init?.method === 'PATCH' || init?.method === 'PUT') {
      return Response.json({ error: { code: 'plans_retired', message: 'Plans are retired. Use Inbox.' } }, { status: 410 })
    }
    if (String(url).includes('/plans/2?')) return Response.json(plan)
    if (String(url).includes('/plan-approval-policy')) return Response.json(policy)

    return Response.json(page)
  }) as typeof fetch
  try {
    assert.deepEqual(await workspaceAgent.agentListPlans({ teamId: team, mine: true }), page)
    assert.deepEqual(await workspaceAgent.agentGetPlan('2', team), plan)
    assert.deepEqual(await workspaceAgent.agentGetPlanApprovalPolicy(team), policy)
    await assert.rejects(workspaceAgent.agentUpdatePlan('2', { status: 'approved' }, team), /Plans are retired/)
    await assert.rejects(workspaceAgent.agentUpdatePlanApprovalPolicy(team, 0), /Plans are retired/)
    assert.deepEqual(calls, [
      `GET /_workspace/agent/plans?teamId=${team}&mine=1`,
      `GET /_workspace/agent/plans/2?teamId=${team}`,
      `GET /_workspace/agent/plan-approval-policy?teamId=${team}`,
      `PATCH /_workspace/agent/plans/2?teamId=${team}`,
      'PUT /_workspace/agent/plan-approval-policy',
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('workspace Task copies import whole UTF-8 messages sequentially and link the stored Task', async () => {
  const originalFetch = globalThis.fetch
  const history = ['user', 'assistant'].map((role, index) => ({
    id: `m-${index}`,
    role: role as 'user' | 'assistant',
    parts: [{ type: 'text', text: '🌱'.repeat(70_000) }],
  }))
  const requests: unknown[] = []

  globalThis.fetch = (async (input, init) => {
    const json = String(init?.body)
    const body = JSON.parse(json)

    requests.push({
      path: input,
      method: init?.method,
      import: body.import,
      baseIndex: body.baseIndex,
      ids: body.messages?.map((message: { id: string }) => message.id),
      forkSessionId: body.forkSessionId,
    })
    if (init?.method === 'PUT') assert.ok(Buffer.byteLength(json) <= 512 * 1024)

    return Response.json({ ok: true })
  }) as typeof fetch

  try {
    await workspaceAgent.agentSyncConversationTranscript({
      teamId: 'team-a',
      sessionId: 'task-copy',
      title: 'Copy',
      import: true,
      agentRuntime: 'codex',
      runtimeId: 'runtime-a',
      messages: history,
    })
    await workspaceAgent.agentRecordFork('original', 'task-copy', 'team-a')
    await workspaceAgent.agentRecordEditFork('original', 'task-edit', 'team-a')
    assert.deepEqual(requests, [
      {
        path: '/_workspace/agent/conversations/task-copy/transcript?teamId=team-a',
        method: 'PUT',
        import: true,
        baseIndex: undefined,
        ids: ['m-0'],
        forkSessionId: undefined,
      },
      {
        path: '/_workspace/agent/conversations/task-copy/transcript?teamId=team-a',
        method: 'PUT',
        import: true,
        baseIndex: 1,
        ids: ['m-1'],
        forkSessionId: undefined,
      },
      {
        path: '/_workspace/agent/conversations/original/forks?teamId=team-a',
        method: 'POST',
        import: undefined,
        baseIndex: undefined,
        ids: undefined,
        forkSessionId: 'task-copy',
      },
      {
        path: '/_workspace/agent/conversations/original/edit-forks?teamId=team-a',
        method: 'POST',
        import: undefined,
        baseIndex: undefined,
        ids: undefined,
        forkSessionId: 'task-edit',
      },
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
