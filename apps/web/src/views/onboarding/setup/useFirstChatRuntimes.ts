import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useDesktopRuntimeStatus, useThisComputer } from '../../../hooks/useThisComputer'
import { agentTier, usable } from '../../../lib/agentName'
import { withApiKeyAgents } from '../../../lib/providerPresentation'
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'

export function useFirstChatRuntimes(teamId?: string) {
  const computer = useThisComputer()
  const userId = useCurrentUser()?.id
  const host = useDesktopRuntimeStatus(userId)
  const runtimes = useRuntimeInstancesQuery(teamId)
  const instances = useAccountLabelledInstances(runtimes.isError ? [] : (runtimes.data ?? []))
  const runningHere = host.data?.mode === 'full_local_runtime' && host.data.phase === 'running'
  // Only signed-in personal agents. Named connections are chosen explicitly in the chat.
  const available = withApiKeyAgents(instances, []).filter(
    (runtime) =>
      usable(runtime) &&
      !runtime.deletion &&
      !runtime.apiKeyOf &&
      runtime.kind === 'local' &&
      runtime.local?.ownerUserId === userId &&
      runtime.local?.online &&
      runtime.local.signedIn &&
      !runtime.local.shared &&
      !runtime.local.apiKey &&
      !runtime.local.customProvider &&
      (agentTier(runtime, computer) !== 'local' || runningHere),
  )

  return { available, host, computer, instances, runtimes }
}
