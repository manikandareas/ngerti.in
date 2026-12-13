import { useInfiniteQuery } from '@tanstack/react-query'
import { t } from '../../i18n'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { requestCodeDiff } from '../../app/workspace/code/workMode'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'
import { toast } from '../ui/toast'
import { WorkCard } from './LinkedWork'
import type { Work } from './LinkedWork'

export function useLinkedWork(
  teamId: string,
  originId: string | null,
  visible: boolean,
  onOpen: (id: string) => void,
) {
  const paneId = usePaneId()
  const path = '/agent/conversations/' + encodeURIComponent(originId ?? '') + '/work'
  const result = useInfiniteQuery({
    queryKey: [...queryKeys.team(teamId), 'linked-work', originId, 'pages'],
    initialPageParam: 'latest',
    queryFn: async ({ pageParam }) => {
      const page = await request<Work[] | { items: Work[]; next?: string }>(
        withQuery(path, { teamId, cursor: pageParam }),
      )

      return Array.isArray(page) ? { items: page, next: undefined } : page
    },
    getNextPageParam: (last) => last.next,
    enabled: !!teamId && !!originId && visible,
    refetchInterval: !visible
      ? false
      : (query) => {
          const pages = query.state.data?.pages

          return pages?.some((page) =>
            page.items.some((row) =>
              ['queued', 'preparing', 'working', 'needs_input', 'waiting'].includes(row.status),
            ),
          )
            ? 3500
            : 12_000
        },
    retry: false,
    staleTime: 0,
  })
  const hidden =
    (result.isError && !result.isFetchNextPageError) || !result.isFetchedAfterMount || !visible
  const work = hidden ? [] : (result.data?.pages.flatMap((page) => page.items) ?? [])
  const more =
    !hidden && result.hasNextPage ? (
      <div className="py-2 text-center text-xs text-tertiary">
        <button
          type="button"
          className="hover:text-main"
          disabled={result.isFetching}
          onClick={() => void result.fetchNextPage({ cancelRefetch: false })}
        >
          {result.isFetchingNextPage
            ? t('Loading…')
            : result.isFetchNextPageError
              ? t('Retry')
              : t('Show earlier task updates')}
        </button>
      </div>
    ) : null
  const rows = work.map((row) => ({
    at: Date.parse(row.at),
    key: 'linked-' + row.id,
    node: (
      <div className="mx-auto max-w-3xl px-4 py-1">
        <WorkCard
          work={row}
          onOpen={(diff) => {
            if (diff) requestCodeDiff(teamId, paneId, row.sessionId, row.runId)
            onOpen(row.sessionId)
          }}
          control={async (action) => {
            try {
              await request(
                withQuery(path + '/' + encodeURIComponent(row.id) + '/review', { teamId }),
                'POST',
                { action, version: row.review?.version },
              )
            } catch (error) {
              toast.apiError(t('Could not update the review'), error)
            } finally {
              await result.refetch()
            }
          }}
        />
      </div>
    ),
  }))

  const answerable = work.flatMap((row) =>
    row.canAnswer ? (row.questionIds ?? []).map((id) => ({ sessionId: row.sessionId, id })) : [],
  )

  return { rows, answerable, more }
}
