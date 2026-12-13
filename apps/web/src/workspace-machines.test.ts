import { expect, test } from 'bun:test'

import { refreshWorkspaceRuntimeModels, workspaceMachines } from './workspace-machines.ts'

test('device lists and Box agent changes use the workspace transport', async () => {
  const previous = globalThis.fetch
  const teamId = 'team-1'
  const devices = { devices: [{ deviceId: 'box/1', platform: 'linux' }], boxAvailable: true }
  const calls: unknown[] = []

  globalThis.fetch = (async (path, init) => {
    calls.push([init?.method, path, init?.body ? JSON.parse(String(init.body)) : undefined])

    return Response.json(String(path).startsWith('/_workspace/agent/devices?') ||
      path === '/_workspace/agent/devices' ? devices : {})
  }) as typeof fetch
  try {
    expect(await workspaceMachines.boxListDevices()).toEqual(devices)
    expect(await workspaceMachines.boxListDevices({ metrics: false })).toEqual(devices)
    expect(await workspaceMachines.boxListDevices({ metrics: true, teamId })).toEqual(devices)
    await workspaceMachines.boxCreateAgent('box/1', teamId, 'codex', 'Review')
    await workspaceMachines.boxRemoveAgent('box/1', teamId, 'uuid-1')
    await workspaceMachines.localShareSet('box/1', teamId, {
      level: 'full',
      everyone: false,
      userIds: ['member', 'manager'],
      managerIds: ['manager'],
    })
    await workspaceMachines.localShareSet('box/1', teamId, {
      level: 'approve',
      everyone: true,
      userIds: [],
    })
    expect(calls).toEqual([
      ['GET', '/_workspace/agent/devices', undefined],
      ['GET', '/_workspace/agent/devices', undefined],
      ['GET', '/_workspace/agent/devices?metrics=true&teamId=team-1', undefined],
      ['POST', '/_workspace/agent/devices/box%2F1/agents', { teamId, provider: 'codex', label: 'Review' }],
      ['DELETE', '/_workspace/agent/devices/box%2F1/agents/uuid-1?teamId=team-1', undefined],
      ['PUT', '/_workspace/agent/devices/box%2F1/share?teamId=team-1', {
        level: 'full', everyone: false, userIds: ['member', 'manager'], managerIds: ['manager'],
      }],
      ['PUT', '/_workspace/agent/devices/box%2F1/share?teamId=team-1', {
        level: 'approve', everyone: true, userIds: [],
      }],
    ])
  } finally {
    globalThis.fetch = previous
  }
})

test('refreshing available models uses the selected runtime', async () => {
  const previous = globalThis.fetch
  const teamId = '0123456789abcdef01234567'

  globalThis.fetch = (async (url, init) => {
    expect(url).toBe(`/_workspace/teams/${teamId}/agent-runtimes/local-owner/models/refresh`)
    expect(init?.method).toBe('POST')

    return Response.json({ changed: true })
  }) as typeof fetch
  try {
    expect(await refreshWorkspaceRuntimeModels(teamId, 'local-owner')).toBe(true)
    expect(await refreshWorkspaceRuntimeModels(teamId, undefined)).toBe(false)
  } finally {
    globalThis.fetch = previous
  }
})

test('Box actions and account reads use their scoped workspace endpoints', async () => {
  const teamId = '0123456789abcdef01234567'
  const accountId = 'fedcba9876543210fedcba98'
  const team = `/_workspace/teams/${teamId}`
  const box = '/_workspace/agent/devices/box-1/box'
  const instabox = `${team}/instabox-accounts`
  const account = { id: accountId, label: 'Fixture', createdAt: '2026-11-21T00:00:00Z' }
  const sizes = [{ vcpus: 4, memMiB: 8192 }]
  const quotas = [{ runtimeId: 'runtime-1', provider: 'codex', available: false, windows: [] }]
  const access = { everyone: false, userIds: ['member'] }
  const calls: unknown[] = []
  const originalFetch = globalThis.fetch

  globalThis.fetch = (async (path, init) => {
    expect(new Headers(init?.headers).get('x-ngertiin-client')).toBe('workspace')
    calls.push([init?.method, path, init?.body ? JSON.parse(String(init.body)) : undefined])
    if (path === instabox && init?.method === 'GET') return Response.json({ accounts: [account] })
    if (path === `${instabox}/${accountId}`) return Response.json({ sizes })
    if (path === `${box}?teamId=${teamId}`) return Response.json({ ok: true, machineLeft: true })
    if (path === `${team}/computers/box-1/auto-install`) return Response.json({ enabled: false })
    if (path === `${team}/box-billing/page`)
      return Response.json({ url: 'https://stripe.example.test' })
    if (path === `${team}/runtime-desktop/runtime/local-fixture`)
      return Response.json({ display: 0 })
    if (path === `${team}/agent-runtimes/quota`) return Response.json({ quotas })
    if (path === `${team}/agent-runtimes/quota/history?range=7d`)
      return Response.json({ series: [] })

    return Response.json({})
  }) as typeof fetch

  try {
    expect(await workspaceMachines.instaboxAccounts(teamId)).toEqual([account])
    expect(await workspaceMachines.instaboxSizes(teamId, accountId)).toEqual(sizes)
    await workspaceMachines.boxCreate('', teamId, 4, access, accountId)
    await workspaceMachines.boxPause('box-1', teamId)
    await workspaceMachines.boxResume('box-1', teamId)
    expect(await workspaceMachines.boxDelete('box-1', teamId)).toEqual({
      ok: true,
      machineLeft: true,
    })
    expect(await workspaceMachines.deviceSetAutoInstall('box-1', teamId, false)).toEqual({
      enabled: false,
    })
    expect(await workspaceMachines.boxBillingPage(teamId, 4)).toEqual({
      url: 'https://stripe.example.test',
    })
    expect(await workspaceMachines.atlasListRuntimeQuotas(teamId)).toEqual(quotas)
    expect(await workspaceMachines.atlasGetRuntimeQuotaHistory(teamId, '7d')).toEqual([])
    expect(await workspaceMachines.openSessionDesktop(teamId, 'runtime/local-fixture')).toEqual({
      display: 0,
    })
    expect(calls).toEqual([
      ['GET', instabox, undefined],
      ['GET', `${instabox}/${accountId}`, undefined],
      [
        'POST',
        '/_workspace/agent/devices/boxes',
        { teamId, vcpus: 4, access, instaboxAccountId: accountId },
      ],
      ['POST', `${box}/pause?teamId=${teamId}`, undefined],
      ['POST', `${box}/resume?teamId=${teamId}`, undefined],
      ['DELETE', `${box}?teamId=${teamId}`, undefined],
      ['PUT', `${team}/computers/box-1/auto-install`, { enabled: false }],
      ['POST', `${team}/box-billing/page`, { vcpus: 4 }],
      ['GET', `${team}/agent-runtimes/quota`, undefined],
      ['GET', `${team}/agent-runtimes/quota/history?range=7d`, undefined],
      ['POST', `${team}/runtime-desktop/runtime/local-fixture`, undefined],
    ])
  } finally {
    globalThis.fetch = originalFetch
  }
})
