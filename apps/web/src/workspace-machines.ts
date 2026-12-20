import { desktopPath } from '../host/runtime-desktop-path.ts'

import { request, withQuery } from './workspace-request.ts'

import type {
  BoxSize,
  DeviceExecAuditPage,
  InstaboxAccount,
  LocalRuntimeActivityPage,
  ShareApprovalStatus,
} from './api/device-types'
import type { RuntimeInstance, RuntimeQuota, RuntimeQuotaHistorySeries } from './types/runtime'

const devicePath = (deviceId: string, teamId?: string, suffix = '') =>
  withQuery(`/agent/devices/${encodeURIComponent(deviceId)}${suffix}`, { teamId })

const deviceAgentPath = (deviceId: string, agent?: string) =>
  devicePath(deviceId, undefined, agent ? `/agents/${encodeURIComponent(agent)}` : '/agents')

const computerPath = (teamId: string, deviceId: string) =>
  `/teams/${encodeURIComponent(teamId)}/computers/${encodeURIComponent(deviceId)}`

const instaboxPath = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/instabox-accounts`

function runtimePath(teamId: string, runtimeId?: string) {
  const base = `/teams/${encodeURIComponent(teamId)}/agent-runtimes`

  return runtimeId ? `${base}/${encodeURIComponent(runtimeId)}` : base
}

export async function refreshWorkspaceRuntimeModels(teamId?: string, runtimeId?: string) {
  if (!teamId || !runtimeId) return false

  return (await request<{ changed: boolean }>(
    `${runtimePath(teamId, runtimeId)}/models/refresh`, 'POST', undefined, 45_000,
  )).changed
}

export function listWorkspaceLocalRuntimeActivity(deviceId: string, before?: string) {
  return request<LocalRuntimeActivityPage>(
    withQuery(`/agent/devices/${encodeURIComponent(deviceId)}/runtime-activity`, {
      limit: 20,
      before,
    }),
  )
}

export function renameWorkspaceDevice(deviceId: string, label: string, teamId?: string) {
  return request<{ ok: true }>(devicePath(deviceId, teamId), 'PATCH', { label })
}

export function listWorkspaceDeviceAudit(deviceId: string, before?: string) {
  return request<DeviceExecAuditPage>(
    withQuery(devicePath(deviceId, undefined, '/audit'), {
      includeUnfinished: 'true',
      limit: 20,
      before,
    }),
  )
}

export const workspaceMachines = {
  boxListDevices: (options) =>
    request(withQuery('/agent/devices', { metrics: options?.metrics, teamId: options?.teamId })),
  boxJoinToken: () => request('/agent/devices/join-tokens', 'POST', { expiresInSec: 3600 }),
  openSessionDesktop: (teamId, sessionId) =>
    request(`/teams/${encodeURIComponent(teamId)}/runtime-desktop/${desktopPath(sessionId)}`, 'POST'),
  boxCreate: (label, teamId, vcpus, access, instaboxAccountId) =>
    request(
      '/agent/devices/boxes',
      'POST',
      { label: label || undefined, teamId, vcpus, access, instaboxAccountId },
      60_000,
    ),
  boxPause: (deviceId, teamId) => request(devicePath(deviceId, teamId, '/box/pause'), 'POST'),
  boxResume: (deviceId, teamId) => request(devicePath(deviceId, teamId, '/box/resume'), 'POST'),
  boxDelete: (deviceId, teamId) => request(devicePath(deviceId, teamId, '/box'), 'DELETE'),
  boxUsage: (teamId) => request(`/teams/${encodeURIComponent(teamId)}/box-usage`),
  boxUsageHistory: (teamId, range) =>
    request(withQuery(`/teams/${encodeURIComponent(teamId)}/box-usage/history`, { range })),
  boxBillingPage: (teamId, vcpus) =>
    request(`/teams/${encodeURIComponent(teamId)}/box-billing/page`, 'POST', { vcpus }, 35_000),
  boxBillingSummary: (teamId) =>
    request(`/teams/${encodeURIComponent(teamId)}/box-billing/subscription`),
  instaboxAccounts: async (teamId) =>
    (await request<{ accounts: InstaboxAccount[] }>(instaboxPath(teamId))).accounts,
  bindInstaboxAccount: (teamId, label, apiKey) =>
    request(instaboxPath(teamId), 'POST', { label, apiKey }),
  unbindInstaboxAccount: (teamId, accountId) =>
    request(`${instaboxPath(teamId)}/${encodeURIComponent(accountId)}`, 'DELETE'),
  instaboxSizes: async (teamId, accountId) =>
    (
      await request<{ sizes: BoxSize[] }>(
        `${instaboxPath(teamId)}/${encodeURIComponent(accountId)}`,
      )
    ).sizes,
  boxCreateAgent: (deviceId, teamId, provider, label, instanceId) =>
    request(deviceAgentPath(deviceId), 'POST', {
      teamId,
      provider,
      label: label || undefined,
      instanceId,
    }),
  boxRenameAgent: (deviceId, teamId, agent, label) =>
    request(deviceAgentPath(deviceId, agent), 'PATCH', { teamId, label }),
  boxRemoveAgent: (deviceId, teamId, agent, offline = false, pendingOnly = false) =>
    request(
      withQuery(deviceAgentPath(deviceId, agent), { teamId, force: offline ? 'true' : undefined, pendingOnly: pendingOnly || undefined }),
      'DELETE',
      undefined,
      50_000,
    ),
  boxRename: (deviceId, teamId, label) => renameWorkspaceDevice(deviceId, label, teamId),
  boxSetAccess: (deviceId, teamId, access) =>
    request(devicePath(deviceId, teamId, '/box/access'), 'PUT', access),
  deviceRemove: (deviceId, teamId) => request(devicePath(deviceId, teamId), 'DELETE'),
  deviceAppUpdate: (deviceId, teamId) =>
    request(`${computerPath(teamId, deviceId)}/app-update`, 'POST'),
  deviceSetAutoInstall: (deviceId, teamId, enabled) =>
    request(`${computerPath(teamId, deviceId)}/auto-install`, 'PUT', { enabled }),
  boxClearCaches: (deviceId, teamId) =>
    request(`${computerPath(teamId, deviceId)}/clear-caches`, 'POST'),
  localShareGet: (deviceId, teamId) => request(devicePath(deviceId, teamId, '/share')),
  localShareSet: (deviceId, teamId, input) =>
    request(devicePath(deviceId, teamId, '/share'), 'PUT', input),
  localShareStatus: async (sessionId) =>
    (
      await request<{ status: ShareApprovalStatus }>(
        withQuery('/agent/devices/share-approvals/mine', { sessionId }),
      )
    ).status,
  computerNotifyShared: async () => 'in-app',
  deviceAccessHistory: (deviceId, teamId, before) =>
    request(
      withQuery(`/agent/devices/${encodeURIComponent(deviceId)}/access-audit`, {
        teamId,
        limit: 20,
        before,
      }),
    ),
  atlasListRuntimeInstances: async (teamId) =>
    (await request<{ runtimes: RuntimeInstance[] }>(runtimePath(teamId))).runtimes,
  atlasListRuntimeQuotas: async (teamId) =>
    (await request<{ quotas: RuntimeQuota[] }>(`${runtimePath(teamId)}/quota`)).quotas,
  atlasGetRuntimeQuotaHistory: async (teamId, range) =>
    (
      await request<{ series: RuntimeQuotaHistorySeries[] }>(
        withQuery(`${runtimePath(teamId)}/quota/history`, { range }),
      )
    ).series,
  atlasGetRuntimeModelConfig: (teamId, runtimeId, pick, providerConnectionId) =>
    request(
      withQuery(`${runtimePath(teamId, runtimeId)}/model-config`, { ...pick, providerConnectionId }),
      'GET',
      undefined,
      60_000,
    ),
  atlasProbeExternalRuntimeProvider: (teamId, url, password) =>
    request(`${runtimePath(teamId)}/probe-provider`, 'POST', { url, authKey: password }),
  atlasPairExternalRuntime: (teamId, input) =>
    request(`${runtimePath(teamId)}/pair`, 'POST', input),
  atlasRegisterExternalRuntime: (teamId, { url, password, provider }) =>
    request(`${runtimePath(teamId)}/external`, 'POST', { url, authKey: password, provider }),
  atlasUpdateRuntimeInstance: (teamId, runtimeId, input) =>
    request(runtimePath(teamId, runtimeId), 'PATCH', input),
  atlasRemoveRuntimeInstance: (teamId, runtimeId) =>
    request(runtimePath(teamId, runtimeId), 'DELETE'),
  atlasGetRuntimeInstanceStatus: (teamId, runtimeId, wake) =>
    request(withQuery(`${runtimePath(teamId, runtimeId)}/status`, { wake: wake ? 1 : undefined })),
  atlasGetRuntimeInstanceMetrics: (teamId, runtimeId, hours) =>
    request(withQuery(`${runtimePath(teamId, runtimeId)}/metrics`, { hours })),
  atlasRequestRuntimeUpdate: (teamId, runtimeId) =>
    request(`${runtimePath(teamId, runtimeId)}/update`, 'POST'),
  atlasStartRuntimeLogin: (teamId, runtimeId) =>
    request(`${runtimePath(teamId, runtimeId)}/login`, 'POST'),
  atlasGetRuntimeLogin: (teamId, runtimeId) => request(`${runtimePath(teamId, runtimeId)}/login`),
  atlasCancelRuntimeLogin: (teamId, runtimeId, attemptId) =>
    request(`${runtimePath(teamId, runtimeId)}/login`, 'DELETE', { attemptId }),
  atlasSubmitRuntimeLoginCode: (teamId, runtimeId, attemptId, code) =>
    request(`${runtimePath(teamId, runtimeId)}/login/code`, 'POST', { attemptId, code }),
  runtimeSignInAsk: (teamId, runtimeId, sessionId) =>
    request(`${runtimePath(teamId, runtimeId)}/sign-in-requests`, 'POST', { sessionId }),
  runtimeSignInSettle: (teamId, runtimeId) =>
    request(`${runtimePath(teamId, runtimeId)}/sign-in-requests`, 'DELETE'),
} satisfies Partial<Window['api']>
