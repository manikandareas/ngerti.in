import { api } from '../../../api'

import type { RuntimeInstance } from '../../../types/runtime'

export type OrgOnboardingCheckDeps = {
  listRuntimes: (teamId: string) => Promise<RuntimeInstance[]>
}

const defaultDeps: OrgOnboardingCheckDeps = {
  listRuntimes: (teamId) => api.atlasListRuntimeInstances(teamId),
}

/**
 * Zero-install org member onboarding (P1.4): true when the team has an active,
 * reachable Org VPS Runtime, which carries the org's own sign-ins, so new members
 * on Web/Mobile/Desktop can skip mandatory Mac pairing.
 */
export function isOrgVpsWorkspaceReady(runtimes: readonly RuntimeInstance[]): boolean {
  return runtimes.some(
    (runtime) =>
      runtime.kind === 'external' && runtime.status === 'active' && runtime.notReady !== true,
  )
}

export async function hasReadyOrgVpsWorkspace(
  teamId: string,
  deps: OrgOnboardingCheckDeps = defaultDeps,
): Promise<boolean> {
  try {
    return isOrgVpsWorkspaceReady(await deps.listRuntimes(teamId))
  } catch {
    return false
  }
}
