import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { listAttempts, comparisonKey } from '../../lib/projectAttempts'
import { Button } from '../ui/button'
import { Results } from './AttemptResults'

export type AttemptsProps = {
  teamId: string
  projectId: string
  sessionId?: string
  groupId?: string
  open: (id: string) => void
  side?: (id: string) => void
}
export function CodeAttempts(props: AttemptsProps) {
  const { teamId, projectId, groupId, sessionId } = props
  const [selected, setSelected] = useState(groupId)
  const key = comparisonKey(teamId, projectId)
  const groups = useQuery({
    queryKey: [...key, 'list'],
    queryFn: () => listAttempts(teamId, projectId),
    retry: false,
  })
  const list = groups.data ?? []
  const id =
    selected ??
    list.find((group) => group.children.some((child) => child.sessionId === sessionId))?.id ??
    list[0]?.id
  const detail = useQuery({
    queryKey: [...key, 'group', id],
    queryFn: () => listAttempts(teamId, projectId, id),
    enabled: !!id,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.[0]?.children.some(
        (row) =>
          row.state === 'preparing' ||
          ((row.state === 'started' || row.state === 'queued') && !row.outcome && !row.result),
      )
        ? 5000
        : false,
  })
  const group = detail.data?.[0]

  if (groups.isError || detail.isError)
    return (
      <p role="alert" className="text-xs">
        {atlasErrorInfo(groups.error ?? detail.error).message}
      </p>
    )

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 text-xs text-secondary">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto text-sm text-main">{t('Compare attempts')}</strong>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void groups.refetch()
            if (id) void detail.refetch()
          }}
        >
          {t('Refresh')}
        </Button>
      </div>
      {list.length > 1 && !groupId && (
        <select
          className="min-w-0 rounded-md border border-line-control bg-surface px-2 py-1.5"
          aria-label={t('Comparison')}
          value={id}
          onChange={(e) => setSelected(e.target.value)}
        >
          {list.map((row) => (
            <option value={row.id} key={row.id}>
              {new Date(row.createdAt).toLocaleString()} · {row.prompt.slice(0, 70)}
            </option>
          ))}
        </select>
      )}
      {group ? (
        <Results {...props} group={group} key={group.id} />
      ) : groups.isLoading || detail.isLoading ? (
        <p role="status">{t('Loading attempts…')}</p>
      ) : (
        <p>
          {t(
            'Choose Compare models on a new Git task to run the same prompt in separate worktrees.',
          )}
        </p>
      )}
    </div>
  )
}
