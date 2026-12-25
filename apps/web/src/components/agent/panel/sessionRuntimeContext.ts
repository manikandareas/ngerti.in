import type { PanelViewCtx } from './ctx'
import type { RuntimeInstance } from '../../../types/runtime'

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
  /** Ngertiin AI, for a Task that can wait for its private Computer. */
  plan?: RuntimeInstance
  update: (patch: Partial<RuntimeTab>) => void
}
