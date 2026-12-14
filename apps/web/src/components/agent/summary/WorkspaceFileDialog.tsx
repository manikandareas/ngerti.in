import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { workspaceFile, workspaceBindingQueryKey } from '../../../lib/projectWorkspace'
import { Modal } from '../../Modal'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { Textarea } from '../../ui/textarea'
import { toast } from '../../ui/toast'

import { ReloadFile } from './ReloadFile'
import { useWorkspaceFileEdit } from './useWorkspaceFileEdit'

import type { WorkspaceFile, WorkspaceBinding } from '../../../lib/projectWorkspace'

type Props = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  onReference?: (path: string) => void
}
export function FileDialog({
  binding,
  teamId,
  sessionId,
  path,
  create,
  onClose,
  onReference,
}: Props & { path: string; create: boolean; onClose: () => void }) {
  const query = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'file', path],
    queryFn: () => workspaceFile(teamId, sessionId, path, binding),
    enabled: !create,
    refetchOnMount: 'always',
    retry: false,
  })
  const [initial, setInitial] = useState<WorkspaceFile>()

  if (!initial && query.isFetchedAfterMount && query.isSuccess && !query.isFetching)
    setInitial(query.data)

  if (create || initial)
    return (
      <FileEditor
        binding={binding}
        teamId={teamId}
        sessionId={sessionId}
        path={path}
        file={create ? undefined : initial}
        onClose={onClose}
        onReference={onReference}
        reload={async () => (await query.refetch({ throwOnError: true })).data}
      />
    )

  return (
    <Modal open onClose={onClose} title={path} width={760}>
      <div className="p-5 text-sm text-secondary">
        {query.isError ? atlasErrorInfo(query.error).message : t('Loading file…')}
      </div>
    </Modal>
  )
}

function FileEditor({
  binding,
  teamId,
  sessionId,
  path,
  file,
  reload,
  onClose,
  onReference,
}: Props & {
  path: string
  file?: WorkspaceFile
  reload: () => Promise<WorkspaceFile | undefined>
  onClose: () => void
}) {
  const edit = useWorkspaceFileEdit({ teamId, sessionId, path, binding, file })
  const { text, setText, pending, busy, error, dirty, save } = edit
  const [discard, setDiscard] = useState(false)
  const close = () => {
    if (busy) return
    if (dirty && !pending) setDiscard(true)
    else onClose()
  }

  return (
    <>
      <Modal
        open
        onClose={close}
        closeOnBackdrop={false}
        title={path}
        width={830}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() =>
                  void navigator.clipboard.writeText(path).then(
                    () => toast.success(t('Path copied')),
                    () => toast.error(t('Could not copy path')),
                  )
                }
              >
                {t('Copy path')}
              </Button>
              {onReference && (
                <Button
                  size="sm"
                  onClick={() => {
                    onReference(path)
                    close()
                  }}
                >
                  {t('Reference in chat')}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <ReloadFile edit={edit} reload={reload} label={t('Reload file')} />
              {(!file || file.editable) && (
                <Button
                  size="sm"
                  disabled={busy || (!dirty && !pending)}
                  onClick={() => void save()}
                >
                  {busy ? t('Saving…') : pending ? t('Check save') : t('Save file')}
                </Button>
              )}
            </div>
          </div>
        }
      >
        <div className="grid gap-2 p-4">
          {error && (
            <p role="alert" className="text-sm text-secondary">
              {error}
            </p>
          )}
          {pending && !busy && (
            <p className="text-xs text-secondary">
              {t('Check the same save before editing again.')}
            </p>
          )}
          {file?.binary ? (
            <p className="text-sm text-secondary">
              {t('Binary file')} · {file.size.toLocaleString()} B
            </p>
          ) : (
            <Textarea
              variant="plain"
              aria-label={t('Workspace file content')}
              value={text}
              spellCheck={false}
              readOnly={Boolean(file && !file.editable) || Boolean(pending) || busy}
              onChange={(event) => setText(event.target.value)}
              className="h-[55vh] w-full resize-y rounded-lg border border-line-control bg-surface p-3 font-mono text-xs leading-5 text-main"
            />
          )}
        </div>
      </Modal>
      {discard && (
        <AppAlertDialog
          open
          title={t('Discard unsaved changes?')}
          description={t('The file on the computer will not be changed.')}
          confirmLabel={t('Discard')}
          onConfirm={onClose}
          onClose={() => setDiscard(false)}
        />
      )}
    </>
  )
}
