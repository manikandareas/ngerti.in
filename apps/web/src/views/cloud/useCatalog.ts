import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'

import type { Catalog, Connection } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'
import type { SkillScope } from '../../api'

type Viewer = Pick<TeamHomeViewProps, 'teamId' | 'currentUserId'>

export function useMarketplaceRefresh({
  teamId,
  currentUserId,
  refreshKey,
}: Viewer & { refreshKey: number }) {
  const client = useQueryClient()
  const previous = useRef(refreshKey)
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: queryKeys.marketplace(teamId, currentUserId) })
  }, [client, teamId, currentUserId])

  useEffect(() => {
    if (previous.current !== refreshKey) refresh()
    previous.current = refreshKey
  }, [refresh, refreshKey])

  return refresh
}

export function useCatalog(
  { teamId, currentUserId }: Viewer,
  filter: string,
  category: string,
  page: number,
  enabled: boolean,
) {
  const url = withQuery(`/teams/${teamId}/composio-connectors/catalog`, {
    group: 'apps',
    q: filter.trim(),
    category: category || undefined,
    page,
  })
  const [settled, setSettled] = useState(url)

  useEffect(() => {
    if (!enabled || !filter || settled === url) return
    const timer = setTimeout(() => setSettled(url), 200)

    return () => clearTimeout(timer)
  }, [enabled, filter, settled, url])

  const { data, error, isFetching } = useQuery({
    queryKey: queryKeys.marketplaceCatalog(teamId, currentUserId, url),
    // Finish the shared directory request even if the user opens another tab.
    queryFn: (context) =>
      request<Catalog>(url, 'GET', undefined, 90_000, filter ? context.signal : undefined),
    enabled: enabled && (!filter || settled === url),
    staleTime: 5 * 60_000,
    gcTime: filter ? 2 * 60_000 : 10 * 60_000,
    retry: false,
  })

  return {
    catalog: enabled ? data : undefined,
    loading: enabled && !data && !error,
    fetching: enabled && isFetching,
    error: enabled && error ? parseAtlasError(error).message : '',
  }
}

type Inventory = { connections: Connection[]; canConnect: boolean; canManageTeam: boolean }

export function useInventory({ teamId, currentUserId }: Viewer) {
  const [failure, setError] = useState('')
  const {
    data: inventory,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: queryKeys.marketplaceConnections(teamId, currentUserId),
    queryFn: () => request<Inventory>(`/teams/${teamId}/composio-connectors`),
    staleTime: 60_000,
    // Returning from an authorization window can change a pending connection immediately.
    refetchOnWindowFocus: (query) =>
      query.state.data?.connections.some((row) => row.status === 'pending') ? 'always' : true,
    retry: false,
  })

  return {
    inventory,
    error: failure || (error ? parseAtlasError(error).message : ''),
    setError,
    reload: refetch,
    isFetching,
  }
}

function useManifest({ teamId, currentUserId }: Viewer, scope: SkillScope, enabled: boolean) {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: queryKeys.marketplaceManifest(teamId, currentUserId, scope),
    queryFn: () => api.teamSkillsGetManifest(teamId, scope),
    enabled,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    retry: false,
  })
  const names = useMemo(() => data && new Set(data.skills.map((entry) => entry.name)), [data])

  return { data, names, isFetching, refetch, error: error ? parseAtlasError(error).message : '' }
}

export function useInstalledSkills(viewer: Viewer, enabled: boolean) {
  const client = useQueryClient()
  const personal = useManifest(viewer, 'personal', enabled)
  const team = useManifest(viewer, 'team', enabled)
  const { teamId, currentUserId } = viewer
  const reload = useCallback(
    () =>
      client.invalidateQueries({ queryKey: queryKeys.marketplaceSkills(teamId, currentUserId) }),
    [client, teamId, currentUserId],
  )

  return {
    installed: { personal: personal.names, team: team.names },
    manifests: { personal: personal.data, team: team.data },
    errors: { personal: personal.error, team: team.error },
    isFetching: personal.isFetching || team.isFetching,
    reloadScope: async (scope: SkillScope) => {
      const result = await (scope === 'personal' ? personal : team).refetch({ throwOnError: true })

      return result.data
    },
    reload,
  }
}
