import { api } from '../../../api'

import type { ProviderConnection } from '../../../types/provider-connections'
import type { RuntimeInstance } from '../../../types/runtime'

export type OrgOnboardingCheckDeps = {
  listRuntimes: (teamId: string) => Promise<RuntimeInstance[]>
  listProviders: (teamId: string) => Promise<ProviderConnection[]>
}

const defaultDeps: OrgOnboardingCheckDeps = {
  listRuntimes: (teamId) => api.atlasListRuntimeInstances(teamId),
  listProviders: (teamId) => api.atlasListProviderConnections(teamId),
}

/**
 * Pure check for zero-install org member onboarding (P1.4):
 * returns true when the team already has an active, reachable Org VPS Runtime
 * AND at least one granted ready Org Provider Connection, allowing new org
 * members on Web/Mobile/Desktop to skip mandatory Mac pairing.
 */
export function isOrgVpsWorkspaceReady(
  runtimes: readonly RuntimeInstance[],
  providers: readonly ProviderConnection[],
): boolean {
  const hasOnlineOrgVpsRuntime = runtimes.some(
    (runtime) =>
      runtime.kind === 'external' && runtime.status === 'active' && runtime.notReady !== true,
  )
  const hasGrantedOrgProvider = providers.some(
    (provider) => provider.scope === 'org' && provider.status === 'ready',
  )

  return hasOnlineOrgVpsRuntime && hasGrantedOrgProvider
}

export async function hasReadyOrgVpsWorkspace(
  teamId: string,
  deps: OrgOnboardingCheckDeps = defaultDeps,
): Promise<boolean> {
  try {
    const [runtimes, providers] = await Promise.all([
      deps.listRuntimes(teamId),
      deps.listProviders(teamId),
    ])

    return isOrgVpsWorkspaceReady(runtimes, providers)
  } catch {
    return false
  }
}
