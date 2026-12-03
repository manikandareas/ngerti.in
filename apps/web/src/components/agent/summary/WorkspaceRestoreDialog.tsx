import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../electron/atlas/error.ts'
import {
  previewWorkspaceRestore,
  restoreWorkspaceCheckpoint,
  workspaceQueryKey,
} from '../../../lib/projectWorkspace'
import type { RestoreSource } from '../../../lib/projectWorkspace'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

export function WorkspaceRestoreDialog({
  teamId,
  sessionId,
  source,
  onClose,
}: {
  teamId: string
  sessionId: string
  source: RestoreSource
  onClose: () => void
}) {
  const client = useQueryClient()
  const [preview, setPreview] = useState<Awaited<
    ReturnType<typeof previewWorkspaceRestore>
  > | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unknown, setUnknown] = useState(false)
  const load = async () => {
    setBusy(true)
    setError('')
    setPreview(null)
    try {
      setPreview(await previewWorkspaceRestore(teamId, sessionId, source))
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const restore = async () => {
    if (!preview) return
    setBusy(true)
    setError('')
    try {
      await restoreWorkspaceCheckpoint(teamId, sessionId, preview.restoreId)
      toast.success(t('Checkpoint restored'))
      onClose()
    } catch (err) {
      const info = atlasErrorInfo(err)
      setError(info.message)
      // Keep the same receipt ID if the computer did not confirm the effect.
      setUnknown(
        !info.code ||
          info.code === 'project_operation_unknown' ||
          info.code === 'project_computer_unavailable',
      )
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
    }
  }
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose()
      }}
      title={
        source.source === 'backup'
          ? t('Restore recovery checkpoint')
          : source.stage === 'start'
            ? t('Restore before run')
            : t('Restore after run')
      }
      width={560}
    >
      <div className="grid gap-3 p-4 text-sm">
        <p className="text-secondary">
          {t(
            'Restore files and the Git staging tree in this isolated worktree. Your branch, commits, conversation, and external effects will not be rewound. A recovery checkpoint is saved before restoring.',
          )}
        </p>
        {!preview && (
          <Button disabled={busy} onClick={() => void load()}>
            {busy ? t('Checking workspace…') : t('Preview restore')}
          </Button>
        )}
        {preview && (
          <>
            <div className="max-h-64 overflow-y-auto rounded-md border border-line-control p-2 text-xs">
              {preview.files.map((file) => (
                <div key={file.path} className="flex gap-2 py-1">
                  <span className="text-secondary">{file.status}</span>
                  <span className="min-w-0 break-all">
                    {file.oldPath ? `${file.oldPath} → ` : ''}
                    {file.path}
                  </span>
                </div>
              ))}
              {!preview.files.length && <p className="text-secondary">{t('No file changes')}</p>}
              {preview.truncated && (
                <p className="text-secondary">{t('Only the first changes are shown.')}</p>
              )}
            </div>
            <p className="text-secondary">
              {preview.stagingChanges
                ? t('The Git staging tree will also change.')
                : t('The Git staging tree is unchanged.')}
            </p>
            <Button disabled={busy} variant="destructive" onClick={() => void restore()}>
              {busy
                ? t('Checking operation…')
                : unknown
                  ? t('Check restore receipt')
                  : t('Restore files')}
            </Button>
            {error && !unknown && (
              <Button disabled={busy} variant="secondary" onClick={() => void load()}>
                {t('Preview again')}
              </Button>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
