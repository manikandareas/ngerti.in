import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { api } from '../api'

/** Shares Settings' cache so key changes reach new and existing conversations together. */
export function useProviderConnections(teamId?: string, boundId?: string, revision?: string) {
  const enabled = Boolean(teamId) && typeof window.api?.atlasListProviderConnections === 'function'
  const query = useQuery({
    queryKey: ['provider-connections', teamId] as const,
    queryFn: () => api.atlasListProviderConnections(teamId!),
    enabled,
  })
  const { refetch } = query

  // The composer can stay mounted while switching to a Task created on another
  // client. Its key may be newer than the cached list, even within staleTime.
  useEffect(() => {
    if (enabled && boundId) void refetch({ cancelRefetch: false })
  }, [teamId, enabled, boundId, revision, refetch])

  return query
}
