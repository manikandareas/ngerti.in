import { request, withQuery } from './workspace-request.ts'

import type { DiagramSummary } from './architecture/schema'
import type { NgertiinDashboard } from './dashboards/schema'
import type { DesignSummary } from './design/schema'

const diagrams = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/architecture-diagrams`
const diagram = (teamId: string, id: string) => `${diagrams(teamId)}/${encodeURIComponent(id)}`
const designs = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/designs`
const design = (teamId: string, id: string) => `${designs(teamId)}/${encodeURIComponent(id)}`
const dashboards = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/dashboards`
const dashboard = (teamId: string, id: string) => `${dashboards(teamId)}/${encodeURIComponent(id)}`
const panel = (teamId: string, dashboardId: string, panelId: string) =>
  `${dashboard(teamId, dashboardId)}/panels/${encodeURIComponent(panelId)}`

// Transport adaptation of electron/atlas/team-extras.ts.
export const workspaceTeamTools = {
  archListDiagrams: async (teamId) =>
    (await request<{ diagrams: DiagramSummary[] }>(diagrams(teamId))).diagrams ?? [],
  archGetDiagram: (teamId, id) => request(diagram(teamId, id)),
  archCreateDiagram: (teamId, name) => request(diagrams(teamId), 'POST', { name }),
  archSaveDiagram: (teamId, id, patch) => request(diagram(teamId, id), 'PUT', patch),
  archDeleteDiagram: async (teamId, id) => {
    await request(diagram(teamId, id), 'DELETE')
  },
  designsList: async (teamId) =>
    (await request<{ designs: DesignSummary[] }>(designs(teamId))).designs ?? [],
  designsStamp: (teamId, id) => request(`${design(teamId, id)}/stamp`),
  designsGet: (teamId, id) => request(design(teamId, id)),
  designsCreate: (teamId, input) => request(designs(teamId), 'POST', input),
  designsReplace: (teamId, id, patch) => request(design(teamId, id), 'PUT', patch),
  designsApplyOps: (teamId, id, ops) => request(`${design(teamId, id)}/ops`, 'POST', { ops }),
  designsDelete: async (teamId, id) => {
    await request(design(teamId, id), 'DELETE')
  },
  dashboardsList: async (teamId) =>
    (await request<{ dashboards: NgertiinDashboard[] }>(dashboards(teamId))).dashboards ?? [],
  dashboardsFormerMembers: async (teamId) =>
    (await request<{ formerMembers?: NgertiinDashboard[] }>(dashboards(teamId))).formerMembers ?? [],
  dashboardsCreate: (teamId, input) => request(dashboards(teamId), 'POST', input),
  dashboardsGet: (teamId, id, viewRange) => request(withQuery(dashboard(teamId, id), viewRange ?? {})),
  dashboardsUpdate: (teamId, id, input) => request(dashboard(teamId, id), 'PUT', input),
  dashboardsDelete: async (teamId, id) => {
    await request(dashboard(teamId, id), 'DELETE')
  },
  dashboardsRefresh: (teamId, id, force, viewRange) =>
    request(
      withQuery(`${dashboard(teamId, id)}/refresh`, { ...viewRange, force: force ? '1' : undefined }),
      'POST',
    ),
  dashboardsCreatePanel: (teamId, id, input) =>
    request(`${dashboard(teamId, id)}/panels`, 'POST', input),
  dashboardsUpdatePanel: (teamId, dashboardId, panelId, input) =>
    request(panel(teamId, dashboardId, panelId), 'PUT', input),
  dashboardsDeletePanel: async (teamId, dashboardId, panelId) => {
    await request(panel(teamId, dashboardId, panelId), 'DELETE')
  },
  dashboardsExecutePanel: (teamId, dashboardId, panelId, force, viewRange) =>
    request(
      withQuery(`${panel(teamId, dashboardId, panelId)}/execute`, {
        ...viewRange,
        force: force ? '1' : undefined,
      }),
      'POST',
    ),
  dashboardsGetAlert: (teamId, dashboardId, panelId) =>
    request(`${panel(teamId, dashboardId, panelId)}/alert`),
  dashboardsSaveAlert: (teamId, dashboardId, panelId, input) =>
    request(`${panel(teamId, dashboardId, panelId)}/alert`, 'PUT', input),
  dashboardsDeleteAlert: (teamId, dashboardId, panelId) =>
    request(`${panel(teamId, dashboardId, panelId)}/alert`, 'DELETE'),
} satisfies Pick<
  Window['api'],
  Extract<keyof Window['api'], `arch${string}` | `designs${string}` | `dashboards${string}`>
>
