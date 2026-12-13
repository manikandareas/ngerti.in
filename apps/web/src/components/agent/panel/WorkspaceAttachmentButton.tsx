import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { atlasErrorInfo } from '../../../../host/atlas/error'
import { t } from '../../../i18n'
import {
  importWorkspaceAttachment,
  workspaceAttachment,
  workspaceQueryKey,
} from '../../../lib/projectWorkspace'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'
import type { AttachmentWorkspace } from '../../../lib/projectWorkspace'
import type { TransferUploadPart } from './parts'

type Props = {
  teamId: string
  sessionId: string
  messageId: string
  part: TransferUploadPart
  workspace: AttachmentWorkspace
}

export function WorkspaceAttachmentButton(props: Props) {
  const [open, setOpen] = useState(false)

  if (
    !props.part.groupId ||
    props.part.status === 'uploading' ||
    props.part.status === 'error' ||
    !props.part.files.some((file) => file.status === 'ready')
  )
    return null

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        {t('Save to workspace')}
      </Button>
      {open && <ImportDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function ImportDialog({
  teamId,
  sessionId,
  messageId,
  part,
  workspace,
  onClose,
}: Props & { onClose: () => void }) {
  const client = useQueryClient()
  const [expectedWorkspace] = useState(workspace)
  const [fileId, setFileId] = useState('')
  const [draftPath, setDraftPath] = useState<string | null>(null)
  const storageKey =
    'ngertiin:workspace-attachment:' +
    JSON.stringify([
      teamId,
      sessionId,
      messageId,
      part.groupId,
      expectedWorkspace.computer.ownerId,
      expectedWorkspace.computer.deviceId,
      expectedWorkspace.workspaceId,
    ])

  type Attempt = { operationId: string; fileId: string; path: string }
  const [pending, setPending] = useState<Attempt | null>(() => {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null')

      return value &&
        typeof value.operationId === 'string' &&
        typeof value.fileId === 'string' &&
        typeof value.path === 'string'
        ? value
        : null
    } catch {
      return null
    }
  })
  const remember = useCallback(
    (value: Attempt | null) => {
      try {
        if (value) localStorage.setItem(storageKey, JSON.stringify(value))
        else if (
          JSON.parse(localStorage.getItem(storageKey) ?? 'null')?.operationId ===
          pending?.operationId
        )
          localStorage.removeItem(storageKey)
      } catch {
        /* The server remains authoritative if storage is unavailable. */
      }
      setPending(value)
    },
    [storageKey, pending?.operationId],
  )
  const [error, setError] = useState('')
  const group = useQuery({
    queryKey: [...workspaceQueryKey(teamId, sessionId), 'attachment', messageId, part.groupId],
    queryFn: () => workspaceAttachment(teamId, sessionId, messageId, part.groupId),
    retry: false,
  })
  const files = (group.data?.files ?? []).filter((file) => file.status === 'ready')
  const file = files.find((item) => item.id === (pending?.fileId ?? fileId)) ?? files[0]
  const path = pending?.path ?? draftPath ?? file?.fileName.split(/[\\/]/).at(-1) ?? ''
  const transfer = useQuery({
    queryKey: [...workspaceQueryKey(teamId, sessionId), 'attachment-import', pending?.operationId],
    queryFn: () =>
      importWorkspaceAttachment(teamId, sessionId, {
        ...pending!,
        messageId,
        groupId: part.groupId,
        expectedWorkspace,
      }),
    enabled: Boolean(pending),
    retry: (count, cause) => count < 3 && atlasErrorInfo(cause).code === 'project_checkout_busy',
    retryDelay: 1500,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchInterval: (query) =>
      query.state.data && 'pending' in query.state.data && !query.state.error ? 1200 : false,
  })
  const busy = transfer.isFetching
  const progress =
    transfer.data && 'pending' in transfer.data ? transfer.data.operation.progress : undefined
  const active = Boolean(transfer.data && 'pending' in transfer.data && !transfer.isError)

  useEffect(() => {
    if (!pending || busy) return
    if (transfer.isError) {
      const info = atlasErrorInfo(transfer.error)

      setError(info.message)
      if (
        [
          'project_file_changed',
          'project_file_forbidden',
          'project_file_type',
          'project_file_too_large',
          'project_file_missing',
          'project_file_unavailable',
          'project_attachment_failed',
          'project_attachment_missing',
          'transfer_expired',
          'task_busy',
          'validation_error',
          'project_workspace_changed',
          'project_operation_conflict',
          'project_operation_cancelled',
        ].includes(info.code ?? '')
      )
        remember(null)
    } else if (transfer.data && !('pending' in transfer.data)) {
      remember(null)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
      toast.success(t('Attachment saved to workspace'))
      onClose()
    }
  }, [
    pending,
    busy,
    transfer.data,
    transfer.error,
    transfer.isError,
    remember,
    client,
    teamId,
    sessionId,
    onClose,
  ])
  const canSave = Boolean((pending || file) && path.trim() && !busy && !active)
  const save = () => {
    if (!canSave) return
    setError('')
    if (pending) void transfer.refetch()
    else if (file) remember({ operationId: crypto.randomUUID(), fileId: file.id, path })
  }
  const inputClass =
    'w-full min-w-0 rounded-md border border-line-control bg-surface px-2.5 py-2 text-sm'

  return (
    <Modal
      open
      title={t('Save attachment to workspace')}
      width={460}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form
        className="space-y-4 p-4"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <div className="space-y-1 text-xs text-secondary">
          <p>{t('Save a copy in this task’s checkout. Existing files will not be replaced.')}</p>
          <p className="break-all text-tertiary">{expectedWorkspace.path}</p>
          {part.archive && <p>{t('The ZIP will be saved as a file, not extracted.')}</p>}
        </div>
        {pending && !files.length ? (
          <p className="break-all text-sm text-secondary">{path}</p>
        ) : group.isPending ? (
          <p className="text-sm text-secondary">{t('Loading attachment…')}</p>
        ) : group.isError ? (
          <p role="alert" className="text-sm text-error">
            {atlasErrorInfo(group.error).message}
          </p>
        ) : !files.length ? (
          <p className="text-sm text-secondary">{t('No downloadable files.')}</p>
        ) : (
          <>
            <label className="block space-y-1 text-xs text-secondary">
              {t('Attachment')}
              <select
                aria-label={t('Attachment')}
                className={inputClass}
                value={file?.id}
                disabled={Boolean(pending)}
                onChange={(event) => {
                  setFileId(event.target.value)
                  setDraftPath(null)
                  setError('')
                }}
              >
                {files.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.fileName}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs text-secondary">
              {t('Workspace file path')}
              <input
                aria-label={t('Workspace file path')}
                className={inputClass}
                value={path}
                disabled={Boolean(pending)}
                onChange={(event) => {
                  setDraftPath(event.target.value)
                  setError('')
                }}
                required
              />
            </label>
          </>
        )}
        {pending && (active || busy) && (
          <div role="status" className="space-y-1 text-xs text-secondary">
            <p>
              {t('Saving attachment on the computer…')}{' '}
              {progress?.percent !== undefined ? `${progress.percent}%` : ''}
            </p>
            {progress?.percent !== undefined && (
              <progress
                aria-label={t('Attachment transfer progress')}
                value={progress.percent}
                max={100}
                className="h-1.5 w-full appearance-none overflow-hidden rounded-full bg-surface-sunken [&::-webkit-progress-bar]:bg-surface-sunken [&::-webkit-progress-value]:bg-action-primary [&::-moz-progress-bar]:bg-action-primary"
              />
            )}
            <p>{t('You can close this dialog and check the result later.')}</p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-error">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            {pending ? t('Close') : t('Cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={!canSave}>
            {busy || active ? t('Saving…') : pending ? t('Check result') : t('Save file')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
