import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, CircleAlert, File, Folder, Loader2, RefreshCw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../electron/atlas/error.ts'
import {
  saveWorkspaceFile,
  workspaceFile,
  workspaceFiles,
  workspaceQueryKey,
  workspaceBindingQueryKey,
  workspaceSearch,
} from '../../../lib/projectWorkspace'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Empty } from '../../secondary-sidebar/rows'

import { SummaryRow } from './ChatSummaryRows'
import type { WorkspaceFile, WorkspaceBinding } from '../../../lib/projectWorkspace'

const inputClass = 'min-w-0 rounded-md border border-line-control bg-surface px-2 py-1.5 text-xs'
type Props = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  onReference?: (path: string) => void
  fullPane?: boolean
}

export function WorkspaceFiles({
  teamId,
  sessionId,
  binding,
  onReference,
  fullPane = false,
}: Props) {
  const [folder, setFolder] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<{ path: string; create: boolean } | null>(null)
  const [newName, setNewName] = useState<string | null>(null)
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const list = useQuery({
    queryKey: [...base, 'files', folder],
    queryFn: () => workspaceFiles(teamId, sessionId, folder, binding),
    enabled: !search,
    refetchInterval: 8_000,
    retry: false,
  })
  const matches = useQuery({
    queryKey: [...base, 'search', search],
    queryFn: () => workspaceSearch(teamId, sessionId, search, binding),
    enabled: Boolean(search),
    retry: false,
  })
  const active = search ? matches : list
  const entries = search
    ? matches.data?.entries.map((entry) => ({ ...entry, name: entry.path }))
    : list.data?.entries.map((entry) => ({
        ...entry,
        path: folder ? folder + '/' + entry.name : entry.name,
      }))
  const choose = (path: string, kind: 'file' | 'directory') => {
    if (kind === 'directory') {
      setFolder(path)
      setSearch('')
      setSearchDraft('')
    } else setSelected({ path, create: false })
  }
  return (
    <div
      className={
        fullPane
          ? 'ssr-stack flex min-h-0 flex-1 flex-col gap-2 pt-3 pb-4'
          : 'flex min-w-0 flex-col gap-1'
      }
    >
      <form
        className="flex gap-1"
        onSubmit={(event) => {
          event.preventDefault()
          setSearch(searchDraft.trim())
        }}
      >
        <input
          aria-label={t('Find workspace files')}
          className={
            fullPane
              ? 'h-9 min-w-0 flex-1 rounded-xl bg-state-selected px-3 text-[13px] text-main outline-none focus-visible:ring-2 focus-visible:ring-line-focus'
              : inputClass + ' flex-1'
          }
          value={searchDraft}
          onChange={(event) => setSearchDraft(event.target.value)}
          placeholder={t('Find files')}
        />
        <Button size="sm" type="submit">
          {t('Search')}
        </Button>
      </form>
      <div className="flex items-center gap-1 py-1 text-xs text-secondary">
        {search ? (
          <Button
            size="sm"
            onClick={() => {
              setSearch('')
              setSearchDraft('')
            }}
          >
            {t('Clear search')}
          </Button>
        ) : (
          <>
            <button
              type="button"
              aria-label={t('Parent folder')}
              disabled={!folder}
              className="rounded p-1 hover:bg-state-hover disabled:opacity-40"
              onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}
            >
              <ArrowUp className="size-3.5" />
            </button>
            <span className="flex-1 truncate" title={folder || binding.path}>
              {folder || (fullPane ? binding.path.split('/').filter(Boolean).at(-1) : '/')}
            </span>
            {fullPane && (
              <button
                type="button"
                aria-label={t('Refresh')}
                onClick={() => void active.refetch()}
                className="rounded-md p-1.5 hover:bg-state-hover"
              >
                <RefreshCw className="size-3.5" />
              </button>
            )}
            <Button size="sm" onClick={() => setNewName('')}>
              {t('New file')}
            </Button>
          </>
        )}
      </div>
      {newName !== null && (
        <form
          className="flex gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (!newName.trim() || newName.includes('/') || newName === '.' || newName === '..')
              return
            setSelected({ path: folder ? folder + '/' + newName : newName, create: true })
            setNewName(null)
          }}
        >
          <input
            aria-label={t('New file name')}
            className={inputClass + ' flex-1'}
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="file.ts"
            required
          />
          <Button size="sm" type="submit">
            {t('Create')}
          </Button>
          <Button size="sm" onClick={() => setNewName(null)}>
            {t('Cancel')}
          </Button>
        </form>
      )}
      {entries?.length ? (
        <div
          className={
            fullPane ? 'ssr-group min-h-0 flex-1 overflow-y-auto' : 'max-h-64 overflow-y-auto'
          }
        >
          {entries.map((entry) => (
            <SummaryRow
              key={entry.path}
              icon={
                entry.kind === 'directory' ? (
                  <Folder className="size-3.5" />
                ) : (
                  <File className="size-3.5" />
                )
              }
              label={entry.name}
              title={entry.path}
              onClick={() => choose(entry.path, entry.kind)}
            />
          ))}
        </div>
      ) : active.isPending ? (
        <Empty
          compact={!fullPane}
          icon={<Loader2 className="animate-spin" />}
          title={t('Loading workspace…')}
        />
      ) : active.isError ? (
        <Empty
          compact={!fullPane}
          icon={<CircleAlert />}
          title={t('Could not load workspace files')}
          note={atlasErrorInfo(active.error).message}
        />
      ) : (
        <Empty
          compact={!fullPane}
          icon={search ? <Search /> : <Folder />}
          title={search ? t('Nothing matches') : t('This folder is empty')}
        />
      )}
      {active.data?.truncated && (
        <p className="text-xs text-tertiary">
          {t('Showing a limited result. Narrow the folder or search.')}
        </p>
      )}
      {selected && (
        <FileDialog
          key={selected.path}
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          path={selected.path}
          create={selected.create}
          onClose={() => setSelected(null)}
          onReference={onReference}
        />
      )}
    </div>
  )
}

function FileDialog({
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
  useEffect(() => {
    if (!initial && query.isFetchedAfterMount && query.isSuccess && !query.isFetching)
      setInitial(query.data)
  }, [initial, query.data, query.isFetchedAfterMount, query.isSuccess, query.isFetching])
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
        reload={async () => (await query.refetch()).data}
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
  const client = useQueryClient()
  const [revision, setRevision] = useState(file?.revision ?? null)
  const [savedText, setSavedText] = useState(file?.text ?? '')
  const [text, setText] = useState(file?.text ?? '')
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState(false)
  const dirty = text !== savedText || revision === null
  const close = () => {
    if (busy) return
    if (dirty && !pending) setDiscard(true)
    else onClose()
  }
  const save = async () => {
    const operationId = pending ?? crypto.randomUUID()
    setPending(operationId)
    setBusy(true)
    setError('')
    try {
      const result = await saveWorkspaceFile(teamId, sessionId, {
        operationId,
        path,
        text,
        expectedRevision: revision,
        expectedWorkspace: binding,
      })
      setRevision(result.revision)
      setSavedText(text)
      setPending(null)
      toast.success(t('File saved'))
    } catch (error) {
      const info = atlasErrorInfo(error)
      setError(info.message)
      if (
        [
          'project_file_changed',
          'project_workspace_changed',
          'project_file_forbidden',
          'project_file_type',
          'project_file_too_large',
          'project_file_missing',
          'project_checkout_busy',
          'task_busy',
          'validation_error',
          'project_operation_failed',
        ].includes(info.code ?? '')
      )
        setPending(null)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
    }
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
              <Button
                size="sm"
                disabled={busy || Boolean(pending)}
                onClick={() =>
                  void reload().then((result) => {
                    if (!result || result.binary) return
                    setRevision(result.revision)
                    setText(result.text ?? '')
                    setSavedText(result.text ?? '')
                    setError('')
                  })
                }
              >
                {t('Reload file')}
              </Button>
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
            <textarea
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
