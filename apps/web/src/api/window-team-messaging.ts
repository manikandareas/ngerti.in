import type {
  LarkAvailableChat,
  LarkBindInput,
  LarkChatMapping,
  LarkConnectionStatus,
  LarkInstallation,
  LarkPairCode,
  LarkUserMapping,
  SlackChannelMapping,
  SlackChannelOption,
  SlackConnectionStatus,
  SlackInstallation,
  SlackUserMapping,
  DiscordConnection,
} from '../types/messaging.ts'

export type TeamMessagingApi = {
  atlasListSlackChannelMappings(teamId: string): Promise<SlackChannelMapping[]>
  atlasGetSlackConnectionStatus(teamId: string): Promise<SlackConnectionStatus>
  atlasGetSlackInstallation(
    teamId: string,
  ): Promise<{ installation: SlackInstallation | null; oauthAvailable: boolean }>
  atlasStartSlackInstall(teamId: string): Promise<void>
  atlasGetDiscordConnection(teamId: string): Promise<DiscordConnection>
  atlasDisconnectDiscord(teamId: string): Promise<void>
  atlasStartDiscordInstall(teamId: string): Promise<void>
  atlasStartDiscordLink(teamId: string): Promise<void>
  atlasCancelSlackOAuth(teamId: string): Promise<void>
  atlasDisconnectSlack(teamId: string): Promise<void>
  atlasListSlackChannels(
    teamId: string,
  ): Promise<{ slackWorkspaceId: string | null; channels: SlackChannelOption[] }>
  atlasGetMySlackUserMapping(teamId: string): Promise<SlackUserMapping | null>
  atlasLinkMySlackUser(
    teamId: string,
    input: { slackWorkspaceId: string; slackUserId: string },
  ): Promise<SlackUserMapping>
  atlasUpsertSlackChannelMapping(
    teamId: string,
    input: { slackWorkspaceId: string; slackChannelId: string; enabled?: boolean },
  ): Promise<SlackChannelMapping>
  atlasDeleteSlackChannelMapping(
    teamId: string,
    slackWorkspaceId: string,
    slackChannelId: string,
  ): Promise<void>
  atlasListSlackUserMappings(teamId: string): Promise<SlackUserMapping[]>
  atlasUpsertSlackUserMapping(
    teamId: string,
    input: {
      slackWorkspaceId: string
      slackUserId: string
      ngertiinUserId: string
      enabled?: boolean
    },
  ): Promise<SlackUserMapping>
  atlasDeleteSlackUserMapping(
    teamId: string,
    slackWorkspaceId: string,
    slackUserId: string,
  ): Promise<void>
  atlasGetLarkInstallation(
    teamId: string,
  ): Promise<{ installation: LarkInstallation | null; webhookUrl: string | null }>
  atlasGetLarkConnectionStatus(teamId: string): Promise<LarkConnectionStatus>
  atlasBindLark(
    teamId: string,
    input: LarkBindInput,
  ): Promise<{ installation: LarkInstallation; webhookUrl: string }>
  atlasDisconnectLark(teamId: string): Promise<void>
  atlasListLarkChatMappings(teamId: string): Promise<LarkChatMapping[]>
  atlasListLarkAvailableChats(teamId: string): Promise<LarkAvailableChat[]>
  atlasUpsertLarkChatMapping(
    teamId: string,
    input: { chatId: string; enabled?: boolean; name?: string },
  ): Promise<LarkChatMapping>
  atlasDeleteLarkChatMapping(teamId: string, chatId: string): Promise<void>
  atlasListLarkUserMappings(teamId: string): Promise<LarkUserMapping[]>
  atlasDeleteLarkUserMapping(teamId: string, openId: string): Promise<void>
  atlasCreateLarkPairCode(teamId: string): Promise<LarkPairCode>
}
