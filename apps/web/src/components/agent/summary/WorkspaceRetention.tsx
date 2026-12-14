import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { changeRetention, previewRetention, workspaceQueryKey } from '../../../lib/projectWorkspace'
import { Button } from '../../ui/button'
import { Checkbox } from '../../ui/checkbox'
import { toast } from '../../ui/toast'

import type {
  RetentionPreview,
  WorkspaceRetention as Retention,
} from '../../../lib/projectWorkspace'

export function WorkspaceRetention({
  teamId,
  sessionId,
  retention,
  compact = false,
}: {
  teamId: string
  sessionId: string
  retention: Retention
  compact?: boolean
}) {
  const [preview, setPreview] = useState<RetentionPreview>()
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()

  if (!retention.managed) return null
  const change = async (input: Parameters<typeof changeRetention>[2]) => {
    setBusy(true)
    try {
      await changeRetention(teamId, sessionId, input)
      setPreview(undefined)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
    }
  }
  const inspect = async () => {
    setBusy(true)
    try {
      setPreview(await previewRetention(teamId, sessionId))
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setBusy(false)
    }
  }

  if (retention.state !== 'ready')
    return (
      <div className="rounded border border-line-control p-2 text-xs text-secondary grid grid-cols-1 min-w-0 gap-2">
        <p>
          {retention.state === 'removed'
            ? t('Workspace retained. Branches and task history are preserved.')
            : retention.state === 'partial'
              ? t('Workspace partially changed. Recreate missing checkouts before continuing.')
              : t('Workspace retention operation is unconfirmed.')}
        </p>
        {!compact &&
          retention.repositories.map((repo) => (
            <p key={repo.path} title={repo.path} className="truncate">
              {repo.relativePath || t('Repository')} · {repo.branch}
            </p>
          ))}
        {retention.state === 'removed' || retention.state === 'partial' ? (
          <Button size="sm" disabled={busy} onClick={() => void change({ action: 'recreate' })}>
            {t('Recreate workspace')}
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void change({ action: 'reconcile' })}>
            {t('Check retention receipt')}
          </Button>
        )}
      </div>
    )
  const { workspaceId, cleanupRevision, cleanupDays, cleanupExcluded } = retention
  const allowExclusion =
    !compact && workspaceId !== undefined && workspaceId !== '' && cleanupRevision !== undefined

  if (!retention.canPreview && !allowExclusion) return null

  return (
    <div className="grid grid-cols-1 min-w-0 gap-1 text-xs text-secondary">
      {allowExclusion && (
        <>
          <p>
            {cleanupDays === 1
              ? t('Project cleanup · 1 day after settlement')
              : cleanupDays
                ? t('Project cleanup · {days} days after settlement', { days: String(cleanupDays) })
                : t('Automatic cleanup is off for this Project.')}
          </p>
          <label className="flex items-start gap-2 py-1 text-main">
            <Checkbox
              className="mt-0.5"
              checked={Boolean(cleanupExcluded)}
              disabled={busy}
              onCheckedChange={(checked) =>
                void change({
                  action: 'exclude',
                  workspaceId,
                  expectedRevision: cleanupRevision,
                  excluded: checked,
                })
              }
            />
            {t('Keep this worktree out of automatic cleanup')}
          </label>
          {!retention.canPreview && (
            <p>{t('Settle this task before previewing manual cleanup.')}</p>
          )}
        </>
      )}
      {retention.canPreview &&
        (!preview ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void inspect()}>
            {t('Preview worktree cleanup')}
          </Button>
        ) : (
          <div className="rounded border border-line-control p-2 grid grid-cols-1 min-w-0 gap-2">
            {preview.eligible ? (
              <>
                <p>
                  {t(
                    'Remove these clean, merged worktree folders? Branches and task history will remain.',
                  )}
                </p>
                {preview.repositories.map((repo) => (
                  <div key={repo.path} className="min-w-0">
                    <p className="font-medium text-main">{repo.relativePath || t('Repository')}</p>
                    <p className="truncate" title={repo.branch}>
                      {repo.branch} · {repo.commit.slice(0, 8)}
                    </p>
                    <details>
                      <summary className="cursor-pointer">{t('Full path')}</summary>
                      <p className="break-all">{repo.path}</p>
                    </details>
                  </div>
                ))}
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void change({ action: 'remove', preview: preview.preview })}
                >
                  {t('Confirm worktree cleanup')}
                </Button>
              </>
            ) : (
              <p>{preview.reason}</p>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              {t('Cancel')}
            </Button>
          </div>
        ))}
    </div>
  )
}
