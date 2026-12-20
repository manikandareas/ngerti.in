import { useState } from 'react'

import { usable } from '../../lib/agentName'
import { useNewConversationRuntime } from '../agent/panel/useNewConversationRuntime'

/** Bot creation and import accept a runtime ID only. Never turn a named key into its host. */
export function useBotDestination(teamId: string) {
  const {
    newConversationRuntime,
    newConversationProviderConnectionId,
    newConversationOptions,
    runtimeInstancesLoading: loading,
    runtimeInstancesError: error,
  } = useNewConversationRuntime(teamId)
  const [choice, select] = useState<string>()
  const options = newConversationOptions ?? (newConversationRuntime ? [newConversationRuntime] : [])
  const accounts = options.filter(
    (account) => !account.apiKeyOf && !account.deletion && !account.starting && usable(account),
  )
  const initial = newConversationProviderConnectionId ? undefined : newConversationRuntime?.id

  // Pin the displayed destination even if the last-used Task account changes.
  if (choice === undefined && initial && !loading && !error) select(initial)
  const selected = accounts.find((account) => account.id === (choice ?? initial))

  return { accounts, selected, select, loading, error }
}
