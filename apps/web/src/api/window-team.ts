import type { SessionConfigPick, SessionConfigState } from './session-config-types.ts'
import type {
  CreateProviderConnectionInput,
  ProviderConnection,
  UpdateProviderConnectionAccessInput,
  UpdateProviderConnectionInput,
} from '../types/provider-connections.ts'
import type { AtlasClustersResponse, AwsAccount, GcpProject } from '../types/provider-accounts.ts'
import type {
  AgentProvider,
  RuntimeInstance,
  RuntimeLoginStatus,
  RuntimeMetrics,
  RuntimeQuota,
  RuntimeQuotaHistoryRange,
  RuntimeQuotaHistorySeries,
  ExternalRuntimeProviderProbe,
  PairExternalRuntimeInput,
  PairedExternalRuntime,
  RegisterExternalRuntimeInput,
  UpdateRuntimeInput,
} from '../types/runtime'
import type { TeamImportPreview } from '../types/team-migration'
import type {
  TeamGoogleClient,
  AtlasTeam,
  OpenAbRuntimeStatus,
  DiscoverableTeam,
  TeamInvitation,
  TeamMember,
  TeamRole,
  HomeLayout,
  HomeLayouts,
  RuntimeFallback,
  TeamActivity,
  TeamActivityRange,
  AgentStats,
  AgentStatsQuery,
  SidebarFavoriteCloudEntry,
  SidebarFavoritesCloudSnapshot,
} from '../types/team.ts'
import type { TeamUsageAnswer, TeamUsageQuery } from '../types/usage.ts'

import type { TeamMessagingApi } from './window-team-messaging.ts'

export type WindowTeamApi = TeamMessagingApi & {
  atlasExportTeam(teamId: string): Promise<boolean>
  atlasPreviewTeamImport(): Promise<TeamImportPreview | null>
  atlasConfirmTeamImport(token: string, sourceMember?: string): Promise<AtlasTeam>
  atlasGetTeamGoogleClient(teamId: string): Promise<TeamGoogleClient>
  atlasSetTeamGoogleClient(teamId: string, clientId: string, clientSecret: string): Promise<void>
  atlasDeleteTeamGoogleClient(teamId: string): Promise<void>
  atlasStartRuntimeLogin(teamId: string, runtimeId: string): Promise<RuntimeLoginStatus>
  atlasGetRuntimeLogin(teamId: string, runtimeId: string): Promise<RuntimeLoginStatus>
  atlasCancelRuntimeLogin(teamId: string, runtimeId: string, attemptId: string): Promise<void>
  atlasSubmitRuntimeLoginCode(
    teamId: string,
    runtimeId: string,
    attemptId: string,
    code: string,
  ): Promise<RuntimeLoginStatus>
  atlasListRuntimeInstances(teamId: string): Promise<RuntimeInstance[]>
  atlasListProviderConnections(teamId: string): Promise<ProviderConnection[]>
  atlasGetProviderConnection(teamId: string, connectionId: string): Promise<ProviderConnection>
  atlasCreateProviderConnection(
    teamId: string,
    input: CreateProviderConnectionInput,
  ): Promise<ProviderConnection>
  atlasUpdateProviderConnection(
    teamId: string,
    connectionId: string,
    patch: UpdateProviderConnectionInput,
  ): Promise<ProviderConnection>
  atlasUpdateProviderConnectionAccess(
    teamId: string,
    connectionId: string,
    access: UpdateProviderConnectionAccessInput,
  ): Promise<ProviderConnection>
  atlasDeleteProviderConnection(teamId: string, connectionId: string): Promise<void>
  atlasListRuntimeQuotas(teamId: string): Promise<RuntimeQuota[]>
  atlasGetRuntimeQuotaHistory(
    teamId: string,
    range: RuntimeQuotaHistoryRange,
  ): Promise<RuntimeQuotaHistorySeries[]>
  atlasProbeExternalRuntimeProvider(
    teamId: string,
    url: string,
    password: string,
  ): Promise<ExternalRuntimeProviderProbe>
  atlasRegisterExternalRuntime(
    teamId: string,
    input: RegisterExternalRuntimeInput,
  ): Promise<{ id: string }>
  atlasPairExternalRuntime(
    teamId: string,
    input: PairExternalRuntimeInput,
  ): Promise<PairedExternalRuntime>
  atlasUpdateRuntimeInstance(
    teamId: string,
    runtimeId: string,
    input: UpdateRuntimeInput,
  ): Promise<RuntimeInstance>
  atlasRemoveRuntimeInstance(teamId: string, runtimeId: string): Promise<void>
  atlasReadRuntimeFile(
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ): Promise<{ name: string; size: number; data: string }>
  atlasReadLinkedFile(
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ): Promise<{ name: string; size: number; data: string; origin: 'this-computer' | 'agent' }>
  atlasOpenHtmlFile(
    local: boolean,
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ): Promise<void>
  atlasTransferLinkedFile(
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ): Promise<{
    groupId: string
    fileId: string
    fileName: string
    size: number
    url: string
    origin: 'this-computer' | 'agent'
  }>
  atlasTransferRuntimeFile(
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ): Promise<{ groupId: string; fileId: string; fileName: string; size: number; url: string }>
  atlasListRuntimeFiles(
    teamId: string,
    runtimeId: string,
    sessionId: string,
    path: string,
  ): Promise<{ entries: { name: string; kind: 'directory' | 'file' }[]; truncated: boolean }>
  atlasGetRuntimeModelConfig(
    teamId: string,
    runtimeId: string,
    pick: SessionConfigPick,
    providerConnectionId?: string,
  ): Promise<SessionConfigState>
  atlasRequestRuntimeUpdate(teamId: string, runtimeId: string): Promise<{ version: string }>
  /** `wake` resumes a paused Box: only a sign-in waiting for its agent asks for it. */
  atlasGetRuntimeInstanceStatus(
    teamId: string,
    runtimeId: string,
    wake?: boolean,
  ): Promise<OpenAbRuntimeStatus>
  atlasGetRuntimeInstanceMetrics(
    teamId: string,
    runtimeId: string,
    hours: number,
  ): Promise<RuntimeMetrics>

  atlasGetSidebarFavorites(teamId: string): Promise<SidebarFavoritesCloudSnapshot>
  atlasPutSidebarFavorites(
    teamId: string,
    entries: SidebarFavoriteCloudEntry[],
    expectedRevision: number,
  ): Promise<SidebarFavoritesCloudSnapshot>
  atlasGetHomeLayout(teamId: string): Promise<HomeLayouts>
  atlasGetRuntimeFallback(teamId: string): Promise<RuntimeFallback>
  atlasPutRuntimeFallback(
    teamId: string,
    runtimeId: string,
    fallbackRuntimeId: string | null,
  ): Promise<unknown>
  atlasGetTeamActivity(teamId: string, range: TeamActivityRange): Promise<TeamActivity>
  atlasGetAgentStats(teamId: string, query: AgentStatsQuery): Promise<AgentStats>
  atlasQueryTeamUsage(teamId: string, query: TeamUsageQuery): Promise<TeamUsageAnswer>
  atlasPutHomeLayout(
    teamId: string,
    scope: 'personal' | 'team',
    layout: HomeLayout | null,
  ): Promise<void>
  atlasCreateTeam(name: string): Promise<AtlasTeam>
  atlasUpdateTeam(teamId: string, input: { name: string }): Promise<AtlasTeam>
  atlasSetTeamAvatar(teamId: string, image: Uint8Array | null): Promise<AtlasTeam>
  atlasSetTeamPersonalComputers(teamId: string, allowed: boolean): Promise<AtlasTeam>
  atlasSetTeamEmailDomainDiscovery(teamId: string, enabled: boolean): Promise<AtlasTeam>
  atlasSetTeamAgentRuntime(teamId: string, runtime: AgentProvider): Promise<AtlasTeam>
  atlasListDiscoverableTeams(): Promise<DiscoverableTeam[]>
  atlasJoinDiscoverableTeam(teamId: string): Promise<AtlasTeam>
  atlasListTeamMembers(teamId: string, includeRemoved?: boolean): Promise<TeamMember[]>
  atlasListTeamInvitations(teamId: string): Promise<TeamInvitation[]>
  atlasCancelTeamInvitation(teamId: string, invitationId: string): Promise<TeamInvitation>
  atlasRemoveTeamMember(teamId: string, memberId: string): Promise<void>
  atlasDeleteTeam(teamId: string): Promise<void>
  atlasLeaveTeam(teamId: string): Promise<void>
  atlasUpdateTeamMemberRole(teamId: string, memberId: string, role: TeamRole): Promise<TeamMember>
  atlasListMyInvitations(): Promise<TeamInvitation[]>
  /** `emailSent` is false when the email failed or is not set up: the invitation still stands. */
  atlasInviteTeamMember(
    teamId: string,
    inviteeEmail: string,
    role?: TeamRole,
  ): Promise<{ invitation: TeamInvitation; emailSent: boolean }>
  atlasResendTeamInvitation(
    teamId: string,
    invitationId: string,
  ): Promise<{ invitation: TeamInvitation; emailSent: boolean }>
  atlasAcceptInvitation(invitationId: string): Promise<TeamInvitation>
  atlasRejectInvitation(invitationId: string): Promise<TeamInvitation>
  atlasGetApiUrl(): Promise<string>
  atlasListClusters(teamId: string): Promise<AtlasClustersResponse>
  atlasUseCluster(
    teamId: string,
    provider: string,
    region: string,
    name: string,
  ): Promise<{ context: string; expiresAt: string | null }>
  atlasListAwsAccounts(teamId: string): Promise<AwsAccount[]>
  atlasListGcpProjects(teamId: string): Promise<GcpProject[]>
}
