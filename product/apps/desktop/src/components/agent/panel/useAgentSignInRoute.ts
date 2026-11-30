import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useManagedComputers } from '../../../hooks/useManagedComputers'
import { useRuntimeInstances } from '../../../hooks/useRuntimeInstances'
import { useTeamMemberList } from '../../../hooks/useTeamMemberList'
import { useCliComputer, useThisComputer } from '../../../hooks/useThisComputer'
import { agentTier } from '../../../lib/agentName'

import { signInRoute } from './agentSignInModel'

import type { SignInRoute } from './agentSignInModel'

/**
 * How this viewer signs an agent's runtime in: its CLI on this computer, the
 * runtime's sign-in dialog, asking whoever can, or no way from here. A Task's
 * sign-in card and a Bot chat's "couldn't reply" line work it out alike.
 */
export function useAgentSignInRoute({
  teamId,
  runtimeId,
  isTeamAdmin,
}: {
  teamId: string | undefined
  runtimeId: string | undefined
  isTeamAdmin: boolean
}): { route: SignInRoute; personalAgent: boolean; onThisComputer: boolean } {
  const owner = useThisComputer()
  const cliComputer = useCliComputer()
  const viewerId = useCurrentUser()?.id
  const { instances } = useRuntimeInstances(teamId)
  const managed = useManagedComputers(teamId, runtimeId?.startsWith('local_') === true)
  const personalAgent = runtimeId?.startsWith('local_') === true
  const instance = instances.find((candidate) => candidate.id === runtimeId)
  const runtime = instance ?? { id: runtimeId, label: '' }
  const onThisComputer = personalAgent && agentTier(runtime, owner) === 'local'
  const routeOf = (members: Parameters<typeof signInRoute>[0]['members']) =>
    signInRoute({
      runtimeId,
      viewerId,
      isTeamAdmin,
      onThisComputer: personalAgent && agentTier(runtime, cliComputer) === 'local',
      instance,
      members,
      manages: (deviceId) => managed.has(deviceId),
    })
  // Who to ask never depends on the members; only their names do.
  const asksSomeone = routeOf(null).kind === 'ask'
  const route = routeOf(useTeamMemberList(teamId, asksSomeone))

  return { route, personalAgent, onThisComputer }
}
