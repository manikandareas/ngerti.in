import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceTeamTools as tools } from './workspace-team-tools.ts'

const team = '0123456789abcdef01234567'
const resourceId = 'a'.repeat(24)
const panelId = 'b'.repeat(24)
const teamPath = `/_workspace/teams/${team}`
const diagrams = `${teamPath}/architecture-diagrams`
const designs = `${teamPath}/designs`
const dashboards = `${teamPath}/dashboards`
const dashboard = `${dashboards}/${resourceId}`
const panel = `${dashboard}/panels/${panelId}`

test('workspace project tools use the upstream persistence contracts', async () => {
  const originalFetch = globalThis.fetch
  const document = { id: resourceId, name: 'Workspace example' }
  const former = { id: 'c'.repeat(24), name: 'Former member' }
  const snapshots = { snapshots: [] }
  const responses = new Map<string, unknown>([
    [`GET ${diagrams}`, { diagrams: [document] }],
    [`GET ${designs}`, { designs: [document] }],
    [`GET ${dashboards}`, { dashboards: [document], formerMembers: [former] }],
    [`GET ${designs}/${resourceId}/stamp`, { updatedAt: '2026-11-25T00:00:00Z' }],
    [`POST ${dashboard}/refresh?preset=last7&force=1`, snapshots],
    [`GET ${panel}/alert`, { alert: null }],
    [`DELETE ${panel}/alert`, { ok: true }],
  ])
  const calls: [string, unknown][] = []

  globalThis.fetch = (async (path, init) => {
    const key = `${init?.method} ${path}`

    calls.push([key, typeof init?.body === 'string' ? JSON.parse(init.body) : undefined])
    if (responses.has(key)) return Response.json(responses.get(key))
    if (init?.method === 'DELETE') return new Response(null, { status: 204 })

    return Response.json(document)
  }) as typeof fetch

  try {
    assert.deepEqual(await tools.archListDiagrams(team), [document])
    assert.deepEqual(await tools.archCreateDiagram(team, 'Workspace example'), document)
    assert.deepEqual(await tools.archGetDiagram(team, resourceId), document)
    await tools.archSaveDiagram(team, resourceId, { name: 'Updated diagram' })
    await tools.archDeleteDiagram(team, resourceId)
    assert.deepEqual(await tools.designsList(team), [document])
    await tools.designsCreate(team, { name: 'Example design' })
    await tools.designsGet(team, resourceId)
    const stamp = await tools.designsStamp(team, resourceId)

    await tools.designsReplace(team, resourceId, { pages: [], updatedAt: stamp.updatedAt })
    await tools.designsApplyOps(team, resourceId, [{ op: 'rename', name: 'Updated design' }])
    await tools.designsDelete(team, resourceId)
    assert.deepEqual(await tools.dashboardsList(team), [document])
    assert.deepEqual(await tools.dashboardsFormerMembers(team), [former])
    const dashboardInput = {
      name: 'Workspace example',
      timeRange: { periodStart: '2026-11-01', periodEnd: '2026-11-25', granularity: 'day' as const },
    }

    await tools.dashboardsCreate(team, dashboardInput)
    await tools.dashboardsGet(team, resourceId, { preset: 'last7' })
    await tools.dashboardsUpdate(team, resourceId, { visibility: 'team' })
    assert.deepEqual(await tools.dashboardsRefresh(team, resourceId, true, { preset: 'last7' }), snapshots)
    const panelInput = { title: 'Total', kind: 'scalar' as const, code: 'console.log(1)' }

    await tools.dashboardsCreatePanel(team, resourceId, panelInput)
    await tools.dashboardsUpdatePanel(team, resourceId, panelId, { title: 'New total' })
    await tools.dashboardsExecutePanel(team, resourceId, panelId, false, { preset: 'last14' })
    assert.deepEqual(await tools.dashboardsGetAlert(team, resourceId, panelId), { alert: null })
    const alertInput = {
      enabled: false,
      metric: { extract: 'scalar' as const },
      condition: { op: 'gt' as const, threshold: 10 },
      channels: [{ type: 'email' as const, to: ['fixture@example.test'] }],
    }

    await tools.dashboardsSaveAlert(team, resourceId, panelId, alertInput)
    assert.deepEqual(await tools.dashboardsDeleteAlert(team, resourceId, panelId), { ok: true })
    await tools.dashboardsDeletePanel(team, resourceId, panelId)
    await tools.dashboardsDelete(team, resourceId)
    assert.deepEqual(calls, [
      [`GET ${diagrams}`, undefined],
      [`POST ${diagrams}`, { name: 'Workspace example' }],
      [`GET ${diagrams}/${resourceId}`, undefined],
      [`PUT ${diagrams}/${resourceId}`, { name: 'Updated diagram' }],
      [`DELETE ${diagrams}/${resourceId}`, undefined],
      [`GET ${designs}`, undefined],
      [`POST ${designs}`, { name: 'Example design' }],
      [`GET ${designs}/${resourceId}`, undefined],
      [`GET ${designs}/${resourceId}/stamp`, undefined],
      [`PUT ${designs}/${resourceId}`, { pages: [], updatedAt: stamp.updatedAt }],
      [`POST ${designs}/${resourceId}/ops`, { ops: [{ op: 'rename', name: 'Updated design' }] }],
      [`DELETE ${designs}/${resourceId}`, undefined],
      [`GET ${dashboards}`, undefined],
      [`GET ${dashboards}`, undefined],
      [`POST ${dashboards}`, dashboardInput],
      [`GET ${dashboard}?preset=last7`, undefined],
      [`PUT ${dashboard}`, { visibility: 'team' }],
      [`POST ${dashboard}/refresh?preset=last7&force=1`, undefined],
      [`POST ${dashboard}/panels`, panelInput],
      [`PUT ${panel}`, { title: 'New total' }],
      [`POST ${panel}/execute?preset=last14`, undefined],
      [`GET ${panel}/alert`, undefined],
      [`PUT ${panel}/alert`, alertInput],
      [`DELETE ${panel}/alert`, undefined],
      [`DELETE ${panel}`, undefined],
      [`DELETE ${dashboard}`, undefined],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
