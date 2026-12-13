import { request } from './workspace-request.ts'
import { cancelWorkspaceTeamOAuth, startWorkspaceTeamOAuth } from './workspace-team-oauth.ts'

import type { PosthogIntegration, PosthogProject } from './types/posthog'
import type { WindowPosthogApi } from './api/window-posthog'

const base = (teamId: string, id?: string) =>
  `/teams/${encodeURIComponent(teamId)}/posthog-integrations${id ? '/' + encodeURIComponent(id) : ''}`

export const workspacePosthog = {
  atlasListPosthogIntegrations: async (teamId) =>
    (await request<{ integrations: PosthogIntegration[] }>(base(teamId))).integrations,
  atlasGetPosthogScopeCatalog: (teamId) => request(`${base(teamId)}/scope-catalog`),
  atlasStartPosthogOAuth: async (teamId, input) => {
    const { bindingId, accountName } = await startWorkspaceTeamOAuth('posthog', teamId, input)

    return { ok: true as const, bindingId, teamId, accountName }
  },
  atlasCancelPosthogOAuth: (teamId) => cancelWorkspaceTeamOAuth('posthog', teamId),
  atlasUnbindPosthogIntegration: async (teamId, id) => {
    await request(base(teamId, id), 'DELETE')
  },
  atlasListPosthogAvailableProjects: async (teamId, id) =>
    (await request<{ projects: PosthogProject[] }>(`${base(teamId, id)}/available-projects`)).projects,
  atlasUpdatePosthogProjects: (teamId, id, projectIds) =>
    request(`${base(teamId, id)}/projects`, 'PUT', { projectIds }),
  atlasGetPosthogIntegrationAccess: (teamId, id) => request(`${base(teamId, id)}/access`),
  atlasUpdatePosthogIntegrationAccess: (teamId, id, access) =>
    request(`${base(teamId, id)}/access`, 'PUT', access),
} satisfies WindowPosthogApi
