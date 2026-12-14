import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { githubDetails } from '../../lib/projectGithub'
import { workspaceQueryKey } from '../../lib/projectWorkspace'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'

import { summary, copy, external } from './githubReview'
import { PullPanel } from './PullPanel'

import type { ReviewProps as Props } from './githubReview'

export function CodeGithubReview(props: Props) {
  const { teamId, sessionId, resourceId, repository, onLink, onBack } = props
  const detail = useQuery({
    queryKey: [...workspaceQueryKey(teamId, sessionId), 'github', repository, resourceId],
    queryFn: ({ signal }) => githubDetails(teamId, sessionId, { repository, resourceId }, signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const item = detail.data

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 text-xs">
      <div className="flex justify-between gap-1">
        <Button variant="secondary" size="sm" onClick={onBack}>
          {t('Linked items')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={detail.isFetching}
          onClick={() => void detail.refetch()}
        >
          {t('Refresh')}
        </Button>
      </div>
      {detail.isFetching && <div role="status">{t('Checking revision and permissions…')}</div>}
      {detail.isError ? (
        <p role="alert">{atlasErrorInfo(detail.error).message}</p>
      ) : (
        item && (
          <>
            <div className="grid min-w-0 gap-1">
              <Button variant="plain" className={external} onClick={() => onLink(item.url)}>
                {item.remote} #{item.number} ↗
              </Button>
              <strong className="break-words text-base text-main">{item.title}</strong>
              <span>
                {item.kind === 'issue'
                  ? t('Issue')
                  : item.draft
                    ? t('Draft pull request')
                    : t('Pull request')}{' '}
                · {item.state}
              </span>
            </div>
            {item.description && (
              <details>
                <summary className={summary}>{t('Description')}</summary>
                <p className={copy}>{item.description}</p>
              </details>
            )}
            <details open={item.kind === 'issue'}>
              <summary className={summary}>
                {t('Discussion')} · {item.comments?.length ?? '–'}
              </summary>
              {item.comments?.map((row) => (
                <div key={row.id} className="border-l border-line-control px-2 py-1.5">
                  <strong>{row.author}</strong>
                  <p className={copy}>{row.text}</p>
                </div>
              )) ?? t('Discussion unavailable')}
            </details>
            <PrivateNote
              {...props}
              key={item.url + (item.kind === 'pull' ? item.head : '')}
              url={item.url}
              head={item.kind === 'pull' ? item.head : undefined}
            />
            {item.kind === 'pull' && (
              <PullPanel
                key={JSON.stringify([item.head, item.baseCommit])}
                {...props}
                pr={item}
                updating={detail.isFetching}
              />
            )}
          </>
        )
      )}
    </div>
  )
}
function PrivateNote({
  teamId,
  sessionId,
  resourceId,
  url,
  head,
  attach,
}: Props & { url: string; head?: string }) {
  const key = `ngertiin.privateNote.${JSON.stringify([teamId, sessionId, resourceId, head])}`
  const [note, setNote] = useState(() => readAccountStorage(key) ?? '')

  return (
    <div className="grid gap-1 rounded-lg bg-state-selected p-2">
      <label className="grid gap-1">
        {t('Private note for this task')}
        <Textarea
          className="resize-y"
          rows={2}
          value={note}
          onChange={(e) => {
            setNote(e.target.value)
            writeAccountStorage(key, e.target.value)
          }}
        />
      </label>
      <Button
        variant="secondary"
        className="justify-self-end"
        size="sm"
        onClick={() =>
          attach([url, head ? `@ ${head}` : '', note.trim()].filter(Boolean).join('\n'))
        }
      >
        {t('Add to prompt')}
      </Button>
    </div>
  )
}
