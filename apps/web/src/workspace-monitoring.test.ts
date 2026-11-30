import assert from 'node:assert/strict'
import test from 'node:test'

import { workspaceMonitoring as monitoring } from './workspace-monitoring.ts'

test('monitoring overview and connector views use the original Team-scoped API contracts', async () => {
  const previous = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const id = 'a'.repeat(24)
  const base = `/_workspace/teams/${team}`
  const grafana = `${base}/grafana-instances`
  const betterstack = `${base}/betterstack-integrations`
  const binding = `${betterstack}/${id}`
  const grafanaFixture = { id, name: 'Fixture Grafana', grafanaUrl: 'https://grafana.example.test' }
  const stackFixture = { id, label: 'Fixture monitoring' }
  const share = { mode: 'members' as const, memberIds: ['member'] }
  const access = { memberAllowList: ['member'] }
  const overview = { rows: [{ integrationId: id, name: 'Fixture monitor', status: 'up' }], providerErrors: [] }
  const expected: Array<[string, unknown, unknown]> = [
    [`GET ${base}/monitoring/overview`, undefined, overview],
    [`GET ${grafana}`, undefined, { instances: [grafanaFixture] }],
    [`GET ${grafana}`, undefined, [grafanaFixture]],
    [`POST ${grafana}`, { name: grafanaFixture.name, grafanaUrl: grafanaFixture.grafanaUrl, saToken: 'fixture' }, grafanaFixture],
    [`DELETE ${grafana}/${id}`, undefined, undefined],
    [`GET ${betterstack}`, undefined, { integrations: [stackFixture] }],
    [`POST ${betterstack}`, { label: stackFixture.label, uptimeApiToken: 'fixture', share }, stackFixture],
    [`PATCH ${binding}`, { label: 'Updated', telemetryApiToken: null }, { ...stackFixture, label: 'Updated' }],
    [`GET ${binding}/access`, undefined, access],
    [`PUT ${binding}/access`, access, access],
    [`GET ${binding}/uptime/monitors`, undefined, { monitors: [{ id: 'monitor' }] }],
    [`GET ${binding}/uptime/heartbeats`, undefined, { heartbeats: [{ id: 'heartbeat' }] }],
    [`GET ${binding}/uptime/incidents`, undefined, { incidents: [{ id: 'incident' }] }],
    [`GET ${binding}/telemetry/dashboards`, undefined, { dashboards: [{ id: 'dashboard' }] }],
    [`GET ${binding}/telemetry/sources`, undefined, { sources: [{ id: 'source' }] }],
    [`GET ${binding}/telemetry/collectors`, undefined, {}],
    [`DELETE ${binding}`, undefined, undefined],
  ]
  let index = 0
  globalThis.fetch = (async (url, init) => {
    const [path, body, reply] = expected[index++] ?? []
    assert.equal(`${init?.method} ${String(url)}`, path)
    assert.deepEqual(init?.body ? JSON.parse(String(init.body)) : undefined, body)
    assert.equal(new Headers(init?.headers).get('x-ngertiin-client'), 'workspace')
    return reply === undefined ? new Response(null, { status: 204 }) : Response.json(reply)
  }) as typeof fetch
  try {
    assert.deepEqual(await monitoring.atlasGetMonitoringOverview(team), overview)
    assert.deepEqual(await monitoring.atlasListGrafanaInstances(team), [grafanaFixture])
    assert.deepEqual(await monitoring.atlasListGrafanaInstances(team), [grafanaFixture])
    assert.deepEqual(await monitoring.atlasBindGrafanaInstance(team, grafanaFixture.name, grafanaFixture.grafanaUrl, 'fixture'), grafanaFixture)
    await monitoring.atlasUnbindGrafanaInstance(team, id)
    assert.deepEqual(await monitoring.atlasListBetterStackIntegrations(team), [stackFixture])
    assert.deepEqual(await monitoring.atlasBindBetterStackIntegration(team, stackFixture.label, 'fixture', null, share), stackFixture)
    assert.deepEqual(await monitoring.atlasUpdateBetterStackIntegration(team, id, { label: 'Updated', telemetryApiToken: null }), { ...stackFixture, label: 'Updated' })
    assert.deepEqual(await monitoring.atlasGetBetterStackIntegrationAccess(team, id), access)
    assert.deepEqual(await monitoring.atlasUpdateBetterStackIntegrationAccess(team, id, access), access)
    assert.deepEqual(await monitoring.atlasListBetterStackMonitors(team, id), [{ id: 'monitor' }])
    assert.deepEqual(await monitoring.atlasListBetterStackHeartbeats(team, id), [{ id: 'heartbeat' }])
    assert.deepEqual(await monitoring.atlasListBetterStackIncidents(team, id), [{ id: 'incident' }])
    assert.deepEqual(await monitoring.atlasListBetterStackDashboards(team, id), [{ id: 'dashboard' }])
    assert.deepEqual(await monitoring.atlasListBetterStackSources(team, id), [{ id: 'source' }])
    assert.deepEqual(await monitoring.atlasListBetterStackCollectors(team, id), [])
    await monitoring.atlasUnbindBetterStackIntegration(team, id)
    assert.equal(index, expected.length)
  } finally {
    globalThis.fetch = previous
  }
})

test('Uptime Kuma connector setup and monitor views use the original Team binding', async () => {
  const previous = globalThis.fetch
  const team = '0123456789abcdef01234567'
  const id = 'b'.repeat(24)
  const root = `/_workspace/teams/${team}/uptime-kuma-instances`
  const binding = `${root}/${id}`
  const instance = { id, label: 'Fixture status', baseUrl: 'https://status.example.test', username: null, authType: 'token' }
  const input = { label: instance.label, baseUrl: instance.baseUrl, authToken: 'fixture', username: null }
  const share = { mode: 'members' as const, memberIds: ['member'] }
  const monitor = { id: 1, name: 'Fixture service', status: 1 }
  const expected: Array<[string, unknown, unknown]> = [
    [`GET ${root}`, undefined, { instances: [] }],
    [`POST ${root}`, { label: input.label, baseUrl: input.baseUrl, authToken: input.authToken, share }, instance],
    [`GET ${root}`, undefined, { instances: [instance] }],
    [`PATCH ${binding}`, { label: 'Updated', authToken: null }, { ...instance, label: 'Updated' }],
    [`GET ${binding}/monitors`, undefined, { monitors: [monitor] }],
    [`GET ${binding}/monitors/1`, undefined, { monitor }],
    [`DELETE ${binding}`, undefined, undefined],
    [`GET ${root}`, undefined, { instances: [] }],
  ]
  let index = 0
  globalThis.fetch = (async (url, init) => {
    const [path, body, reply] = expected[index++] ?? []
    assert.equal(`${init?.method} ${String(url)}`, path)
    assert.deepEqual(init?.body ? JSON.parse(String(init.body)) : undefined, body)
    assert.equal(new Headers(init?.headers).get('x-ngertiin-client'), 'workspace')
    return reply === undefined ? new Response(null, { status: 204 }) : Response.json(reply)
  }) as typeof fetch
  try {
    assert.deepEqual(await monitoring.atlasListUptimeKumaInstances(team), [])
    assert.deepEqual(await monitoring.atlasBindUptimeKumaInstance(team, input, share), instance)
    assert.deepEqual(await monitoring.atlasListUptimeKumaInstances(team), [instance])
    assert.deepEqual(await monitoring.atlasUpdateUptimeKumaInstance(team, id, { label: 'Updated', authToken: null }), { ...instance, label: 'Updated' })
    assert.deepEqual(await monitoring.atlasListUptimeKumaMonitors(team, id), [monitor])
    assert.deepEqual(await monitoring.atlasGetUptimeKumaMonitor(team, id, monitor.id), monitor)
    await monitoring.atlasUnbindUptimeKumaInstance(team, id)
    assert.deepEqual(await monitoring.atlasListUptimeKumaInstances(team), [])
    assert.equal(index, expected.length)
  } finally {
    globalThis.fetch = previous
  }
})
