import { useState } from 'react'

import { usable } from '../../lib/agentName'
import { useNewConversationRuntime } from '../agent/panel/useNewConversationRuntime'

/** Import still accepts runtime IDs only. Creation can preserve a named private account. */
export function useBotDestination(teamId: string, allowKeys = false) {
  const {
    newConversationRuntime,
    newConversationAgent,
    newConversationOptions,
    runtimeInstancesLoading: loading,
    runtimeInstancesError: error,
  } = useNewConversationRuntime(teamId)
  const [choice, select] = useState<string>()
  const options = newConversationOptions ?? (newConversationRuntime ? [newConversationRuntime] : [])
  const accounts = options.filter(
    (account) =>
      (!account.apiKeyOf ||
        (allowKeys && account.chat?.privateComputer && !account.apiKeyOf.managed)) &&
      !account.deletion &&
      !account.starting &&
      usable(account),
  )
  const initial = (newConversationAgent ?? newConversationRuntime)?.id

  // Pin the displayed destination even if the last-used Task account changes.
  if (choice === undefined && initial && !loading && !error) select(initial)
  const selected = accounts.find((account) => account.id === (choice ?? initial))

  return { accounts, selected, select, loading, error }
}
