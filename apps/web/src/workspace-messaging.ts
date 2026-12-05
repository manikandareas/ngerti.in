import { request, withQuery } from './workspace-request.ts'
import { cancelWorkspaceTeamOAuth, startWorkspaceTeamOAuth } from './workspace-team-oauth.ts'

import type { SlackChannelMapping, SlackUserMapping } from './types/messaging'

const slack = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/slack-installations`
const discord = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/discord-installations`
const inTeam = (path: string, teamId: string) => withQuery(path, { teamId })
const mappingPath = (collection: string, workspaceId: string, id: string) =>
  `/slack/${collection}/${encodeURIComponent(workspaceId)}/${encodeURIComponent(id)}`

// Transport adaptation of electron/atlas/slack.ts and discord.ts.
export const workspaceMessaging = {
  atlasGetSlackConnectionStatus: (teamId) => request(`${slack(teamId)}/status`),
  atlasGetSlackInstallation: (teamId) => request(slack(teamId)),
  atlasStartSlackInstall: async (teamId) => { await startWorkspaceTeamOAuth('slack', teamId) },
  atlasCancelSlackOAuth: (teamId) => cancelWorkspaceTeamOAuth('slack', teamId),
  atlasDisconnectSlack: async (teamId) => { await request(slack(teamId), 'DELETE') },
  atlasListSlackChannels: (teamId) => request(`${slack(teamId)}/channels`),
  atlasListSlackChannelMappings: async (teamId) =>
    (await request<{ mappings: SlackChannelMapping[] }>(inTeam('/slack/mappings', teamId))).mappings ?? [],
  atlasGetMySlackUserMapping: async (teamId) =>
    (await request<{ mapping: SlackUserMapping | null }>(inTeam('/slack/user-mappings/me', teamId))).mapping ?? null,
  atlasLinkMySlackUser: async (teamId, input) =>
    (await request<{ mapping: SlackUserMapping }>('/slack/user-mappings/self', 'PUT', { teamId, ...input })).mapping,
  atlasUpsertSlackChannelMapping: async (teamId, input) =>
    (await request<{ mapping: SlackChannelMapping }>('/slack/mappings', 'PUT', { teamId, ...input })).mapping,
  atlasDeleteSlackChannelMapping: async (teamId, workspaceId, channelId) => {
    await request(inTeam(mappingPath('mappings', workspaceId, channelId), teamId), 'DELETE')
  },
  atlasListSlackUserMappings: async (teamId) =>
    (await request<{ mappings: SlackUserMapping[] }>(inTeam('/slack/user-mappings', teamId))).mappings ?? [],
  atlasUpsertSlackUserMapping: async (teamId, input) =>
    (await request<{ mapping: SlackUserMapping }>('/slack/user-mappings', 'PUT', { teamId, ...input })).mapping,
  atlasDeleteSlackUserMapping: async (teamId, workspaceId, userId) => {
    await request(inTeam(mappingPath('user-mappings', workspaceId, userId), teamId), 'DELETE')
  },
  atlasGetDiscordConnection: (teamId) => request(discord(teamId)),
  atlasDisconnectDiscord: async (teamId) => { await request(discord(teamId), 'DELETE') },
  atlasStartDiscordInstall: async (teamId) => { await startWorkspaceTeamOAuth('discord', teamId) },
  atlasStartDiscordLink: async (teamId) => {
    await startWorkspaceTeamOAuth('discord', teamId, undefined, 'start-link')
  },
} satisfies Pick<Window['api'],
  Extract<keyof Window['api'], `atlas${string}Slack${string}` | `atlas${string}Discord${string}`>
>
