import { useInfiniteQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useSession } from '../../api/hooks'
import { keys } from '../../api/queries'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { snack } from '../../kit/snack'

import { pathOf } from './read'

import type { Work } from '../../../../web/src/components/channels/linkedWorkModel'
export type { Work }
type WorkPage = { items: Work[]; next?: string }
const empty: Work[] = []

export const ongoing = new Set(['preparing', 'working', 'queued', 'stopping', 'waiting'])
export function useLinked(origin: string | undefined, visible: boolean) {
  const session = useSession()
  const path = pathOf(origin ?? '', '/work')
  const enabled = !!session && !!origin && visible
  const query = useInfiniteQuery({
    queryKey: keys.work(session?.server.id ?? '', session?.server.teamId ?? '', origin ?? ''),
    enabled,
    subscribed: enabled,
    meta: { secret: true },
    staleTime: 0,
    retry: false,
    initialPageParam: 'latest',
    queryFn: async ({ pageParam }) => {
      const page = await session!.api.get<WorkPage | Work[]>(path, {
        teamId: session!.server.teamId,
        cursor: pageParam,
      })

      return Array.isArray(page) ? { items: page } : page
    },
    getNextPageParam: (page: WorkPage) => page.next,
    refetchInterval: (q) =>
      enabled &&
      q.state.data?.pages.some((p) =>
        p.items.some((w) => ongoing.has(w.status) || w.delivery === 'pending'),
      )
        ? 10000
        : false,
  })
  const pages =
    enabled && (!query.isError || query.isFetchNextPageError) && query.isFetchedAfterMount
      ? query.data?.pages
      : undefined
  const work = useMemo(() => {
    if (!pages) return empty
    const seen = new Set<string>()

    return pages
      .flatMap((p) => p.items)
      .filter((w) => {
        const key = `${w.sourceId}/${w.sessionId}`

        if (seen.has(key)) return false
        seen.add(key)

        return true
      })
  }, [pages])

  async function control(row: Work, action: string) {
    if (!session || !origin) return
    if (servers.active() !== session.server) return
    const stop = action === 'stop'
    const id = stop ? row.id : (row.reviewId ?? row.id)

    try {
      await session.api.send(
        'POST',
        `${path}/${encodeURIComponent(id)}${stop ? '/stop' : '/review'}?teamId=${encodeURIComponent(
          session.server.teamId,
        )}`,
        stop ? { streamId: row.streamId } : { action, version: row.review?.version },
      )
      if (stop) snack.show({ text: copy().mobile.stopping })
    } catch {
      snack.show({ text: copy().mobile.changed })
    } finally {
      void query.refetch()
    }
  }

  return {
    work,
    control,
    more: query.hasNextPage,
    load: () => void query.fetchNextPage({ cancelRefetch: false }),
    retry: () => void query.refetch(),
    failed: enabled && query.isError,
  }
}
