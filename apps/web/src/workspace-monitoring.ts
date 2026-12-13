import { request } from './workspace-request.ts'

import type {
  BetterStackCollector,
  BetterStackDashboard,
  BetterStackHeartbeat,
  BetterStackIncident,
  BetterStackIntegration,
  BetterStackMonitor,
  BetterStackSource,
  UptimeKumaInstance,
  UptimeKumaMonitor,
} from './types/infra-integrations'
import type { GrafanaInstance } from './types/onprem-git'

const team = (teamId: string) => `/teams/${encodeURIComponent(teamId)}`
const grafana = (teamId: string) => `${team(teamId)}/grafana-instances`
const betterstack = (teamId: string, id?: string) =>
  `${team(teamId)}/betterstack-integrations${id ? '/' + encodeURIComponent(id) : ''}`
const uptimeKuma = (teamId: string, id?: string) =>
  `${team(teamId)}/uptime-kuma-instances${id ? '/' + encodeURIComponent(id) : ''}`

// Transport adaptation of electron/atlas/grafana.ts, betterstack.ts and uptime-kuma.ts (5f19c1db).
export const workspaceMonitoring = {
  atlasGetMonitoringOverview: (teamId) => request(`${team(teamId)}/monitoring/overview`),
  atlasListUptimeKumaInstances: async (teamId) =>
    (await request<{ instances?: UptimeKumaInstance[] }>(uptimeKuma(teamId))).instances ?? [],
  atlasBindUptimeKumaInstance: (teamId, input, share) =>
    request(uptimeKuma(teamId), 'POST', {
      label: input.label,
      baseUrl: input.baseUrl,
      ...(input.username ? { username: input.username } : {}),
      ...(input.password ? { password: input.password } : {}),
      ...(input.authToken ? { authToken: input.authToken } : {}),
      ...(share ? { share } : {}),
    }),
  atlasUpdateUptimeKumaInstance: (teamId, id, patch) =>
    request(uptimeKuma(teamId, id), 'PATCH', patch),
  atlasUnbindUptimeKumaInstance: (teamId, id) =>
    request(uptimeKuma(teamId, id), 'DELETE'),
  atlasListUptimeKumaMonitors: async (teamId, id) =>
    (await request<{ monitors?: UptimeKumaMonitor[] }>(`${uptimeKuma(teamId, id)}/monitors`)).monitors ?? [],
  atlasGetUptimeKumaMonitor: async (teamId, id, monitorId) =>
    (await request<{ monitor: UptimeKumaMonitor }>(`${uptimeKuma(teamId, id)}/monitors/${encodeURIComponent(String(monitorId))}`)).monitor,
  atlasListGrafanaInstances: async (teamId) => {
    const result = await request<{ instances?: GrafanaInstance[] } | GrafanaInstance[]>(grafana(teamId))

    return Array.isArray(result) ? result : result.instances ?? []
  },
  atlasBindGrafanaInstance: (teamId, name, grafanaUrl, saToken) =>
    request(grafana(teamId), 'POST', { name, grafanaUrl, saToken }),
  atlasUnbindGrafanaInstance: (teamId, id) =>
    request(`${grafana(teamId)}/${encodeURIComponent(id)}`, 'DELETE'),
  atlasListBetterStackIntegrations: async (teamId) =>
    (await request<{ integrations?: BetterStackIntegration[] }>(betterstack(teamId))).integrations ?? [],
  atlasBindBetterStackIntegration: (teamId, label, uptimeApiToken, telemetryApiToken, share) =>
    request(betterstack(teamId), 'POST', {
      label,
      ...(uptimeApiToken ? { uptimeApiToken } : {}),
      ...(telemetryApiToken ? { telemetryApiToken } : {}),
      ...(share ? { share } : {}),
    }),
  atlasUpdateBetterStackIntegration: (teamId, id, patch) =>
    request(betterstack(teamId, id), 'PATCH', patch),
  atlasUnbindBetterStackIntegration: (teamId, id) =>
    request(betterstack(teamId, id), 'DELETE'),
  atlasGetBetterStackIntegrationAccess: (teamId, id) =>
    request(`${betterstack(teamId, id)}/access`),
  atlasUpdateBetterStackIntegrationAccess: (teamId, id, access) =>
    request(`${betterstack(teamId, id)}/access`, 'PUT', access),
  atlasListBetterStackMonitors: async (teamId, id) =>
    (await request<{ monitors?: BetterStackMonitor[] }>(`${betterstack(teamId, id)}/uptime/monitors`)).monitors ?? [],
  atlasListBetterStackHeartbeats: async (teamId, id) =>
    (await request<{ heartbeats?: BetterStackHeartbeat[] }>(`${betterstack(teamId, id)}/uptime/heartbeats`)).heartbeats ?? [],
  atlasListBetterStackIncidents: async (teamId, id) =>
    (await request<{ incidents?: BetterStackIncident[] }>(`${betterstack(teamId, id)}/uptime/incidents`)).incidents ?? [],
  atlasListBetterStackDashboards: async (teamId, id) =>
    (await request<{ dashboards?: BetterStackDashboard[] }>(`${betterstack(teamId, id)}/telemetry/dashboards`)).dashboards ?? [],
  atlasListBetterStackSources: async (teamId, id) =>
    (await request<{ sources?: BetterStackSource[] }>(`${betterstack(teamId, id)}/telemetry/sources`)).sources ?? [],
  atlasListBetterStackCollectors: async (teamId, id) =>
    (await request<{ collectors?: BetterStackCollector[] }>(`${betterstack(teamId, id)}/telemetry/collectors`)).collectors ?? [],
} satisfies Partial<Window['api']>
