import type { PanelViewCtx } from './ctx'

export type RuntimeTab = Pick<
  NonNullable<PanelViewCtx['activeTab']>,
  | 'id'
  | 'sessionId'
  | 'agentRuntime'
  | 'runtimeId'
  | 'providerConnectionId'
  | 'runtimeLabel'
  | 'movingTo'
  | 'readOnly'
  | 'foreign'
  | 'streaming'
  | 'timelineEvents'
  | 'workspace'
>
export type SessionRuntimeContext = Pick<
  PanelViewCtx,
  | 'teamId'
  | 'isTeamAdmin'
  | 'runtimeInstances'
  | 'runtimeInstancesLoading'
  | 'runtimeInstancesError'
  | 'runtimeQuotas'
  | 'onOpenAgentSettings'
  | 'currentUser'
  | 'refreshHistory'
> & {
  activeTab: RuntimeTab | null
  update: (patch: Partial<RuntimeTab>) => void
}
