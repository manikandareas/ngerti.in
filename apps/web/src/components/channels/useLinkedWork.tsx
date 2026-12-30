import { useInfiniteQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { requestCodeDiff } from '../../app/workspace/code/workMode'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'
import { toast } from '../ui/toast'
import { usePushed } from './agentChanges'
import { WorkCard } from './LinkedWork'
import type { ChannelAgent } from '../../api'
import type { Work } from './linkedWorkModel'

function earlierLabel(loading: boolean, failed: boolean) {
  if (loading) return t('Loading…')

  return failed ? t('Retry') : t('Show earlier task updates')
}

export function useLinkedWork(
  teamId: string,
  originId: string | null,
  visible: boolean,
  onOpen: (id: string, placement?: 'side') => void,
  onReply?: (row: Work) => void,
  agents?: ChannelAgent[],
) {
  const paneId = usePaneId()
  const pushed = usePushed(teamId)
  const path = '/agent/conversations/' + encodeURIComponent(originId ?? '') + '/work'
  const result = useInfiniteQuery({
    queryKey: queryKeys.linkedWork(teamId, originId),
    initialPageParam: 'latest',
    queryFn: async ({ pageParam, signal }) => {
      const page = await request<Work[] | { items: Work[]; next?: string }>(
        withQuery(path, { teamId, cursor: pageParam }),
        'GET',
        undefined,
        30_000,
        signal,
      )

      return Array.isArray(page) ? { items: page, next: undefined } : page
    },
    getNextPageParam: (last) => last.next,
    enabled: !!teamId && !!originId && visible,
    refetchInterval: !visible
      ? false
      : (query): number | false => {
          const pages = query.state.data?.pages
          const active = pages?.some((page) =>
            page.items.some(
              (row) =>
                ['queued', 'preparing', 'working', 'needs_input', 'waiting', 'stopping'].includes(
                  row.status,
                ) || row.delivery === 'pending',
            ),
          )

          const workingInterval = pushed ? 10_000 : 1_500
          const idleInterval = pushed ? false : 4_000

          return active ? workingInterval : idleInterval
        },
    retry: false,
    staleTime: 0,
  })
  const hidden =
    (result.isError && !result.isFetchNextPageError) || !result.isFetchedAfterMount || !visible
  const earlier =
    !hidden && result.hasNextPage
      ? {
          disabled: result.isFetching,
          load: () => void result.fetchNextPage({ cancelRefetch: false }),
          label: earlierLabel(result.isFetchingNextPage, result.isFetchNextPageError),
        }
      : undefined
  const more = earlier ? (
    <div className="py-2 text-center text-xs text-tertiary">
      <button
        type="button"
        className="hover:text-main"
        disabled={earlier.disabled}
        onClick={earlier.load}
      >
        {earlier.label}
      </button>
    </div>
  ) : null
  const { data, refetch } = result
  const open = useStableCallback(onOpen)
  const reply = useStableCallback((row: Work) => onReply?.(row))
  const canReply = Boolean(onReply)
  // Keep the timeline rows stable while the user types or the sidebar refreshes.
  // React Query preserves the pages when a status read has no changes.
  const linked = useMemo(() => {
    const seen = new Set<string>()
    const work = hidden
      ? []
      : (data?.pages.flatMap((page) => page.items) ?? []).filter((row) => {
          const key = `${row.sourceId}/${row.sessionId}`

          if (seen.has(key)) return false
          seen.add(key)

          return true
        })
    const rows = work.map((row) => ({
      at: Date.parse(row.at),
      key: `linked-${row.sourceId}/${row.sessionId}`,
      originMessageId: row.originMessageId,
      node: (
        <div className={agents ? 'min-w-0' : 'mx-auto max-w-3xl px-4 py-1'}>
          <WorkCard
            work={row}
            agent={agents?.find((agent) => agent.sessionId === row.sourceId)}
            onReply={canReply && row.canReply ? () => reply(row) : undefined}
            onOpen={(diff) => {
              if (diff) requestCodeDiff(teamId, paneId, row.sessionId, row.runId)
              open(row.sessionId, agents && !diff ? 'side' : undefined)
            }}
            control={async (action) => {
              try {
                const stop = action === 'stop'
                const id = stop ? row.id : (row.reviewId ?? row.id)

                await request(
                  withQuery(`${path}/${encodeURIComponent(id)}${stop ? '/stop' : '/review'}`, {
                    teamId,
                  }),
                  'POST',
                  stop ? { streamId: row.streamId } : { action, version: row.review?.version },
                )
              } catch (error) {
                toast.apiError(
                  action === 'stop'
                    ? t('Could not stop this run')
                    : t('Could not update the review'),
                  error,
                )
              } finally {
                await refetch()
              }
            }}
          />
        </div>
      ),
    }))

    const answerable = work.flatMap((row) =>
      row.canAnswer ? (row.questionIds ?? []).map((id) => ({ sessionId: row.sessionId, id })) : [],
    )

    return { rows, work, answerable }
  }, [data, hidden, open, canReply, reply, teamId, paneId, path, refetch, agents])

  return { ...linked, more, earlier }
}
