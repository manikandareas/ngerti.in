import { queryClient } from './query/client.ts'

import type { CloudSelection, CloudSummary } from '../api/cloud'

/** The Ngertiin AI terms on screen for this account; undefined for any other payer. */
export function managedOffer(
  teamId: string | undefined,
  connectionId: string | undefined,
): CloudSelection | undefined {
  if (!teamId || !connectionId) return
  const summaries = queryClient.getQueriesData<CloudSummary>({
    queryKey: ['cloud', teamId],
    predicate: ({ queryKey }) => queryKey[3] === 'summary',
  })

  for (const [, summary] of summaries) {
    if (summary?.offer?.connectionId === connectionId)
      return { connectionId, revision: summary.revision, version: summary.offer.version }
  }
}

/** Shows the Computer a send started, or the terms that refused it. */
export function refreshPlan(teamId: string | undefined) {
  if (teamId) void queryClient.invalidateQueries({ queryKey: ['cloud', teamId] })
}
