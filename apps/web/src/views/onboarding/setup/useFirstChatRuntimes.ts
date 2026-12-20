import { firstChatIssue } from './firstChatIssue'
import { useAccountLabelledInstances } from '../../../hooks/useAccountLabelledInstances'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useDesktopRuntimeStatus, useThisComputer } from '../../../hooks/useThisComputer'
import { agentTier, usable } from '../../../lib/agentName'
import { chatAccounts } from '../../../lib/providerPresentation'
import { useRuntimeInstancesQuery } from '../../../lib/query/runtime'

export function useFirstChatRuntimes(teamId?: string) {
  const computer = useThisComputer()
  const userId = useCurrentUser()?.id
  const host = useDesktopRuntimeStatus(userId)
  const runtimes = useRuntimeInstancesQuery(teamId)
  const instances = useAccountLabelledInstances(runtimes.isError ? [] : (runtimes.data ?? []))
  const runningHere = host.data?.mode === 'full_local_runtime' && host.data.phase === 'running'
  const available = chatAccounts(instances, 'private').filter(
    (runtime) =>
      usable(runtime) &&
      runtime.local?.ownerUserId === userId &&
      (agentTier(runtime, computer) !== 'local' || runningHere),
  )

  const issue = available.length ? undefined : firstChatIssue(instances)

  return { available, host, computer, instances, runtimes, issue }
}
