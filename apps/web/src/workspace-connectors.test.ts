import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceConnectors as connectors } from './workspace-connectors.ts'

test('Plaud and Trello sharing and Resend account settings use the existing team connector contracts', async () => {
  const originalFetch = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const binding = 'a'.repeat(24)
  const member = 'b'.repeat(24)
  const prefix = `/_workspace/teams/${team}`
  const access = { memberAllowList: [member] }
  const share = { mode: 'members' as const, memberIds: [member] }
  const integration = { id: binding, label: 'Fixture notifications', permission: 'sending_access' }
  const resend = `${prefix}/resend-integrations`
  const calls: [string, unknown][] = []

  globalThis.fetch = (async (url, init) => {
    const path = String(url)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined

    calls.push([`${init?.method} ${path}`, body])
    if (path.endsWith('/access')) return Response.json(access)
    if (path === resend && init?.method === 'GET') return Response.json({ integrations: [integration] })
    if (path === resend && init?.method === 'POST') return Response.json(integration)
    if (path === `${resend}/${binding}` && init?.method === 'DELETE') return new Response(null, { status: 204 })
    throw new Error(`Unexpected request: ${path}`)
  }) as typeof fetch

  try {
    assert.deepEqual(await connectors.atlasGetPlaudAccountAccess(team, binding), access)
    assert.deepEqual(await connectors.atlasUpdatePlaudAccountAccess(team, binding, access), access)
    assert.deepEqual(await connectors.atlasGetTrelloAccess(team, binding), access)
    assert.deepEqual(await connectors.atlasUpdateTrelloAccess(team, binding, access), access)
    assert.deepEqual(await connectors.atlasListResendIntegrations(team), [integration])
    assert.deepEqual(await connectors.atlasBindResendIntegration(team, integration.label, 'fixture', share), integration)
    await connectors.atlasUnbindResendIntegration(team, binding)
    assert.deepEqual(calls, [
      [`GET ${prefix}/plaud-accounts/${binding}/access`, undefined],
      [`PUT ${prefix}/plaud-accounts/${binding}/access`, access],
      [`GET ${prefix}/trello-integrations/${binding}/access`, undefined],
      [`PUT ${prefix}/trello-integrations/${binding}/access`, access],
      [`GET ${resend}`, undefined],
      [`POST ${resend}`, { label: integration.label, apiKey: 'fixture', share }],
      [`DELETE ${resend}/${binding}`, undefined],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('GitLab project views use namespace, merge-request and pipeline contracts', async () => {
  const originalFetch = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const binding = 'a'.repeat(24)
  const base = `/_workspace/teams/${team}/gitlab-bindings`
  const project = { id: 42, pathWithNamespace: 'demo/group/project' }
  const namespace = { bindingId: binding, namespaces: [{ fullPath: 'demo/group' }] }
  const mergeRequest = { iid: 1, title: 'Fixture update' }
  const pipeline = { id: 2, status: 'success' }
  const replies = new Map<string, unknown>([
    [`${base}/namespaces`, { bindings: [namespace] }],
    [`${base}/${binding}/projects?namespace=demo%2Fgroup`, { projects: [project] }],
    [`${base}/${binding}/projects/42/merge-requests?state=merged`, { mergeRequests: [mergeRequest] }],
    [`${base}/${binding}/projects/42/pipelines?page=2`, { pipelines: [pipeline] }],
  ])
  const calls: string[] = []

  globalThis.fetch = (async (url, init) => {
    assert.equal(init?.method, 'GET')
    const path = String(url)

    assert.ok(replies.has(path), path)
    calls.push(path)

    return Response.json(replies.get(path))
  }) as typeof fetch
  try {
    assert.deepEqual(await connectors.atlasListGitlabNamespaces(team), [namespace])
    assert.deepEqual(await connectors.atlasListGitlabProjects(team, binding, 'demo/group'), [project])
    assert.deepEqual(await connectors.atlasListGitlabMergeRequests(team, binding, 42, 'merged'), [mergeRequest])
    assert.deepEqual(await connectors.atlasListGitlabPipelines(team, binding, 42, 2), [pipeline])
    assert.deepEqual(calls, [...replies.keys()])
  } finally { globalThis.fetch = originalFetch }
})

test('Linear views load issue details and paginated team issues', async () => {
  const originalFetch = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const binding = 'a'.repeat(24)
  const base = `/_workspace/teams/${team}/linear-workspaces/${binding}`
  const issue = { identifier: 'DEMO-42', title: 'Fixture task' }
  const teams = { teams: [{ id: 'team-a', name: 'Demo' }] }
  const page = { issues: [issue], nextCursor: null }
  const replies = new Map<string, unknown>([
    [`${base}/issues/DEMO-42`, issue],
    [`${base}/teams`, teams],
    [`${base}/teams/team-a/issues?cursor=next%2Fpage`, page],
  ])

  globalThis.fetch = (async (url, init) => {
    assert.equal(init?.method, 'GET')
    assert.ok(replies.has(String(url)), String(url))

    return Response.json(replies.get(String(url)))
  }) as typeof fetch
  try {
    assert.deepEqual(await connectors.atlasGetLinearIssue(team, binding, 'DEMO-42'), issue)
    assert.deepEqual(await connectors.atlasListLinearTeams(team, binding), teams)
    assert.deepEqual(await connectors.atlasListLinearTeamIssues(team, binding, 'team-a', 'next/page'), page)
  } finally { globalThis.fetch = originalFetch }
})

test('Notion and Lark use the upstream Team connector contracts', async () => {
  const originalFetch = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const notion = `/_workspace/teams/${team}/notion-integrations`
  const lark = `/_workspace/teams/${team}/lark-installations`
  const integration = { id: 'a'.repeat(24), label: 'Knowledge' }
  const mapping = { chatId: 'oc_fixture', enabled: true }
  const account = { larkOpenId: 'ou_fixture' }
  const installation = { installation: { appId: 'cli_fixture' }, webhookUrl: 'https://example.test' }
  const status = { connected: true }
  const pairing = { code: 'fixture', expiresAt: '2026-11-25T00:00:00Z' }
  const calls: [string, unknown][] = []
  const responses = new Map<string, unknown>([
    [`GET ${notion}`, { integrations: [integration] }],
    [`POST ${notion}`, integration],
    [`GET ${lark}`, installation],
    [`PUT ${lark}`, installation],
    [`GET ${lark}/status`, status],
    [`GET /_workspace/lark/mappings?teamId=${team}`, { mappings: [mapping] }],
    [`GET /_workspace/lark/available-chats?teamId=${team}`, { chats: [mapping] }],
    ['PUT /_workspace/lark/mappings', { mapping }],
    [`GET /_workspace/lark/user-mappings?teamId=${team}`, { mappings: [account] }],
    ['POST /_workspace/lark/pair-code', pairing],
  ])

  globalThis.fetch = (async (url, init) => {
    const key = `${init?.method} ${url}`

    calls.push([key, typeof init?.body === 'string' ? JSON.parse(init.body) : undefined])
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })
    assert.ok(responses.has(key), key)

    return Response.json(responses.get(key))
  }) as typeof fetch
  try {
    const larkInput = { appId: 'cli_fixture', appSecret: 'fixture', encryptKey: 'fixture', domain: 'feishu' as const }

    assert.deepEqual(await connectors.atlasListNotionIntegrations(team), [integration])
    const share = { mode: 'team' as const, memberIds: [] }

    assert.deepEqual(await connectors.atlasBindNotionIntegration(team, 'Knowledge', 'fixture', share), integration)
    await connectors.atlasUnbindNotionIntegration(team, integration.id)
    assert.deepEqual(await connectors.atlasGetLarkInstallation(team), installation)
    assert.deepEqual(await connectors.atlasGetLarkConnectionStatus(team), status)
    assert.deepEqual(await connectors.atlasBindLark(team, larkInput), installation)
    assert.deepEqual(await connectors.atlasListLarkChatMappings(team), [mapping])
    assert.deepEqual(await connectors.atlasListLarkAvailableChats(team), [mapping])
    assert.deepEqual(await connectors.atlasUpsertLarkChatMapping(team, mapping), mapping)
    await connectors.atlasDeleteLarkChatMapping(team, mapping.chatId)
    assert.deepEqual(await connectors.atlasListLarkUserMappings(team), [account])
    await connectors.atlasDeleteLarkUserMapping(team, account.larkOpenId)
    assert.deepEqual(await connectors.atlasCreateLarkPairCode(team), pairing)
    await connectors.atlasDisconnectLark(team)
    assert.deepEqual(calls, [
      [`GET ${notion}`, undefined],
      [`POST ${notion}`, { label: 'Knowledge', token: 'fixture', share }],
      [`DELETE ${notion}/${integration.id}`, undefined],
      [`GET ${lark}`, undefined],
      [`GET ${lark}/status`, undefined],
      [`PUT ${lark}`, larkInput],
      [`GET /_workspace/lark/mappings?teamId=${team}`, undefined],
      [`GET /_workspace/lark/available-chats?teamId=${team}`, undefined],
      ['PUT /_workspace/lark/mappings', { teamId: team, ...mapping }],
      [`DELETE /_workspace/lark/mappings/${mapping.chatId}?teamId=${team}`, undefined],
      [`GET /_workspace/lark/user-mappings?teamId=${team}`, undefined],
      [`DELETE /_workspace/lark/user-mappings/${account.larkOpenId}?teamId=${team}`, undefined],
      ['POST /_workspace/lark/pair-code', { teamId: team }],
      [`DELETE ${lark}`, undefined],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
