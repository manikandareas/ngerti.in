import { request, withQuery } from './workspace-request.ts'

import type { AtlasTeam, DiscoverableTeam, TeamInvitation, TeamMember } from './types/team.ts'

const team = (id: string) => `/teams/${encodeURIComponent(id)}`
const invite = (id: string) => `/invitations/${encodeURIComponent(id)}`
const runtimeFallbacks = (id: string) => `${team(id)}/runtime-fallbacks`

export const workspaceTeam = {
  atlasListTeams: async () => (await request<{ teams: AtlasTeam[] }>('/teams')).teams,
  atlasListDiscoverableTeams: async () =>
    (await request<{ teams: DiscoverableTeam[] }>('/teams/discoverable')).teams,
  atlasCreateTeam: async (name) =>
    (await request<{ team: AtlasTeam }>('/teams', 'POST', { name })).team,
  atlasJoinDiscoverableTeam: async (id) =>
    (
      await request<{ team: AtlasTeam }>(
        `/teams/discoverable/${encodeURIComponent(id)}/join`,
        'POST',
      )
    ).team,
  atlasUpdateTeam: (id, input) => request(team(id), 'PATCH', input),
  atlasSetTeamAvatar: (id, image) =>
    image
      ? request(
          `${team(id)}/avatar`,
          'PUT',
          new Blob([new Uint8Array(image)], { type: 'application/octet-stream' }),
        )
      : request(`${team(id)}/avatar`, 'DELETE'),
  atlasSetTeamPersonalComputers: (id, allowed) =>
    request(`${team(id)}/personal-computers`, 'PUT', { allowed }),
  atlasSetTeamEmailDomainDiscovery: (id, enabled) =>
    request(`${team(id)}/allowed-email-domains`, 'PUT', { enabled }),
  atlasSetTeamAgentRuntime: (id, runtime) =>
    request(`${team(id)}/agent-runtime`, 'PUT', { runtime }),
  atlasListTeamMembers: async (id, includeRemoved) =>
    (
      await request<{ members: TeamMember[] }>(
        `${team(id)}/members?includeRemoved=${Boolean(includeRemoved)}`,
      )
    ).members,
  atlasListTeamInvitations: async (id) =>
    (await request<{ invitations: TeamInvitation[] }>(`${team(id)}/invitations`)).invitations,
  atlasInviteTeamMember: (id, inviteeEmail, role = 'EDITOR') =>
    request(`${team(id)}/invitations`, 'POST', { inviteeEmail, role }),
  atlasResendTeamInvitation: (id, invitationId) =>
    request(`${team(id)}${invite(invitationId)}/resend`, 'POST'),
  atlasListMyInvitations: async () =>
    (await request<{ invitations: TeamInvitation[] }>('/invitations')).invitations,
  atlasAcceptInvitation: async (id) =>
    (await request<{ invitation: TeamInvitation }>(`${invite(id)}/accept`, 'POST')).invitation,
  atlasRejectInvitation: async (id) =>
    (await request<{ invitation: TeamInvitation }>(`${invite(id)}/reject`, 'POST')).invitation,
  atlasCancelTeamInvitation: async (id, invitationId) =>
    (await request<{ invitation: TeamInvitation }>(`${team(id)}${invite(invitationId)}`, 'DELETE'))
      .invitation,
  atlasUpdateTeamMemberRole: async (id, memberId, role) =>
    (
      await request<{ member: TeamMember }>(
        `${team(id)}/members/${encodeURIComponent(memberId)}`,
        'PATCH',
        { role },
      )
    ).member,
  atlasRemoveTeamMember: (id, memberId) =>
    request(`${team(id)}/members/${encodeURIComponent(memberId)}`, 'DELETE'),
  atlasLeaveTeam: (id) => request(`${team(id)}/leave`, 'POST'),
  atlasDeleteTeam: (id) => request(team(id), 'DELETE'),
  atlasGetSidebarFavorites: (id) => request(`${team(id)}/favorites`),
  atlasPutSidebarFavorites: (id, entries, expectedRevision) =>
    request(`${team(id)}/favorites`, 'PUT', { entries, expectedRevision }),
  atlasGetHomeLayout: (id) => request(`${team(id)}/home-layout`),
  atlasPutHomeLayout: (id, scope, layout) =>
    request(`${team(id)}/home-layout/${scope}`, 'PUT', { layout }),
  atlasGetRuntimeFallback: (id) => request(runtimeFallbacks(id)),
  atlasPutRuntimeFallback: (id, runtimeId, fallbackRuntimeId) =>
    request(`${runtimeFallbacks(id)}/${encodeURIComponent(runtimeId)}`, 'PUT', {
      fallbackRuntimeId,
    }),
  atlasGetTeamActivity: (id, range) => request(withQuery(`${team(id)}/agent-activity`, { range })),
  atlasGetAgentStats: (id, query) => request(withQuery(`${team(id)}/agent-stats`, query)),
  atlasQueryTeamUsage: (id, query) => request(withQuery(`${team(id)}/usage/query`, query)),
} satisfies Partial<Window['api']>
