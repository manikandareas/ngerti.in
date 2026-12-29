/** Every query key starts with its scope, so one `invalidateQueries` on a prefix refreshes all
 *  of it. Build keys here, never inline. */
export const queryKeys = {
  team: (teamId: string) => ['team', teamId] as const,
  linkedWork: (teamId: string, originId: string | null) =>
    [...queryKeys.team(teamId), 'linked-work', originId, 'pages'] as const,
  marketplace: (teamId: string, userId: string) =>
    [...queryKeys.team(teamId), 'marketplace', userId] as const,
  marketplaceCatalog: (teamId: string, userId: string, url: string) =>
    [...queryKeys.marketplace(teamId, userId), 'catalog', url] as const,
  marketplaceConnections: (teamId: string, userId: string) =>
    [...queryKeys.marketplace(teamId, userId), 'connections'] as const,
  marketplaceSkills: (teamId: string, userId: string) =>
    [...queryKeys.marketplace(teamId, userId), 'skills'] as const,
  marketplaceManifest: (teamId: string, userId: string, scope: string) =>
    [...queryKeys.marketplaceSkills(teamId, userId), scope] as const,
  teamMembers: (teamId: string) => [...queryKeys.team(teamId), 'members'] as const,
  /** Under `teamMembers`, so refreshing the members refreshes this too. */
  teamMembersWithRemoved: (teamId: string) =>
    [...queryKeys.teamMembers(teamId), 'with-removed'] as const,
  /** The Chats the sidebar lists: the viewer's agents and the channels they joined. */
  projects: (teamId: string) => [...queryKeys.team(teamId), 'projects'] as const,
  proactive: (teamId: string) => [...queryKeys.team(teamId), 'proactive'] as const,
  routines: (teamId: string) => [...queryKeys.team(teamId), 'routines'] as const,
  routineList: (teamId: string, sessionId: string) =>
    [...queryKeys.routines(teamId), sessionId] as const,
  watches: (teamId: string) => [...queryKeys.team(teamId), 'watches'] as const,
  routineWatches: (teamId: string, triggerId: string) =>
    [...queryKeys.watches(teamId), triggerId] as const,
  briefings: (teamId: string) => [...queryKeys.team(teamId), 'briefing'] as const,
  briefing: (teamId: string, channelId: string, messageId: string) =>
    [...queryKeys.briefings(teamId), channelId, messageId] as const,
  agentSessions: (teamId: string) => [...queryKeys.team(teamId), 'agent-sessions'] as const,
  /** The people in one chat. */
  participants: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'participants', sessionId] as const,
  inbox: (teamId: string) => [...queryKeys.team(teamId), 'inbox'] as const,
  shareApprovals: (teamId: string) => [...queryKeys.team(teamId), 'share-approvals'] as const,
  channelMentions: (teamId: string) => [...queryKeys.team(teamId), 'channel-mentions'] as const,
  credentialOptions: (teamId: string) => [...queryKeys.team(teamId), 'credential-options'] as const,
  taskWindow: (teamId: string, sessionId: string) =>
    [...queryKeys.team(teamId), 'task-window', sessionId] as const,
  channel: (teamId: string, channelId: string) =>
    [...queryKeys.team(teamId), 'channel', channelId] as const,
  /** The computers in a team the viewer manages: they sign those computers' agents in. */
  managedComputers: (teamId: string) => [...queryKeys.team(teamId), 'managed-computers'] as const,
  teamComputers: (teamId: string) => [...queryKeys.team(teamId), 'project-computers'] as const,
  runtimeInstances: (teamId: string) => [...queryKeys.team(teamId), 'runtime-instances'] as const,
  runtimeQuotas: (teamId: string) => [...queryKeys.team(teamId), 'runtime-quotas'] as const,
  runtimeQuotaHistory: (teamId: string, range: string) =>
    [...queryKeys.team(teamId), 'runtime-quota-history', range] as const,
  teamUsage: (teamId: string, query: object) =>
    [...queryKeys.team(teamId), 'team-usage', query] as const,
  /** Under `runtimeInstances`, so a change to the agents reads their status again too. */
  runtimeStatus: (teamId: string, runtimeId: string) =>
    [...queryKeys.runtimeInstances(teamId), runtimeId, 'status'] as const,
  runtimeMetrics: (teamId: string, runtimeId: string, hours: number) =>
    [...queryKeys.team(teamId), 'runtime-metrics', runtimeId, hours] as const,
  runtimeFallback: (teamId: string) => [...queryKeys.team(teamId), 'runtime-fallback'] as const,
  iamPermissions: (teamId: string, provider: string, id: string, principal = '') =>
    [...queryKeys.team(teamId), 'iam', provider, id, principal] as const,
  audit: (teamId: string, ...filters: (string | boolean)[]) =>
    [...queryKeys.team(teamId), 'audit', ...filters] as const,
  memoryScope: (teamId: string, scope: string) =>
    [...queryKeys.team(teamId), 'memories', scope] as const,
  /** Under `memoryScope`, so a change marks both the live and the removed list. */
  memories: (teamId: string, scope: string, state = 'live') =>
    [...queryKeys.memoryScope(teamId, scope), state] as const,
  grafanaInstances: (teamId: string) => [...queryKeys.team(teamId), 'grafana'] as const,
  /** Under `grafanaInstances`, so refreshing the bindings refreshes what was read through them. */
  grafana: (teamId: string, instanceId: string, ...rest: string[]) =>
    [...queryKeys.grafanaInstances(teamId), instanceId, ...rest] as const,
  /** A Cloudflare account's resources, e.g. `cloudflare(teamId, accountId, 'pages', name)`. */
  cloudflare: (teamId: string, accountId: string, ...resource: string[]) =>
    [...queryKeys.team(teamId), 'cloudflare', accountId, ...resource] as const,
}
