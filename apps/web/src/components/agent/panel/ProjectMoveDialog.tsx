import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { t } from '../../../i18n'
import { projectCheckoutOptions } from '../../../lib/projectRegistry'
import { Note } from '../../runtime/RuntimeChoice'
import { RuntimeModal } from '../../runtime/RuntimeModal'
import { Button } from '../../ui/button'

import { RepositoryBaseRefs } from './ProjectCheckoutControl'

import type { ProjectMoveDestination, ProjectMoveRequest } from '../../../api/agent-types'
import type { WorkspaceSelection } from '../../../lib/projectRegistry'

export type ProjectMoveDialogProps = {
  teamId: string
  targetLabel: string
  destination: ProjectMoveDestination
  notice?: string
  onMove: (request: ProjectMoveRequest) => Promise<boolean | undefined>
  onCancel: () => void
}

export function ProjectMoveDialog({
  teamId,
  targetLabel,
  destination,
  notice,
  onMove,
  onCancel,
}: ProjectMoveDialogProps) {
  const [projectId, setProjectId] = useState(destination.pending?.projectId ?? '')
  const [selection, setSelection] = useState<WorkspaceSelection>(
    destination.pending?.selection ?? { mode: 'root' },
  )
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<ProjectMoveRequest | undefined>(destination.pending)
  const project = destination.projects.find((row) => row.id === projectId)
  const options = useQuery({
    queryKey: ['project-checkouts', teamId, projectId],
    queryFn: () => projectCheckoutOptions(teamId, projectId),
    enabled: Boolean(project),
    retry: false,
  })
  const worktrees =
    options.data?.worktrees.filter((row) => !row.unavailable && row.path !== project?.rootPath) ??
    []
  const choose = (mode: WorkspaceSelection['mode']) => {
    if (mode === 'existing') {
      if (worktrees[0]) setSelection({ mode, path: worktrees[0].path })
    } else setSelection({ mode })
  }
  const same =
    receipt?.projectId === projectId &&
    JSON.stringify(receipt.selection) === JSON.stringify(selection)
  const ready =
    project &&
    (same ||
      Boolean(
        options.data &&
        (selection.mode === 'root' ||
          (selection.mode === 'worktree' && options.data.canWorktree) ||
          (selection.mode === 'existing' && worktrees.some((row) => row.path === selection.path))),
      ))
  const submit = async () => {
    if (!ready || busy) return
    const request =
      same && receipt
        ? receipt
        : {
            operationId: crypto.randomUUID(),
            projectId,
            selection,
            sourceWorkspaceId: destination.sourceWorkspaceId,
            projectRevision: project.revision,
          }

    setReceipt(request)
    setBusy(true)
    try {
      await onMove(request)
    } finally {
      setBusy(false)
    }
  }
  const control =
    'w-full min-w-0 rounded-xl border border-line-control bg-surface-sheet px-3 py-2.5 text-sm text-main'

  return (
    <RuntimeModal
      scene="folder"
      open
      onClose={() => {
        if (!busy) onCancel()
      }}
      title={
        destination.sameComputer
          ? t('Move to another Project')
          : t('Move to {name}?', { name: targetLabel })
      }
      closeOnBackdrop={false}
      description={
        destination.sameComputer
          ? t(
              'Keep this Task link and its connection. Recent messages travel into a new session. Files and local changes stay in the original Project.',
            )
          : t(
              'Only conversation history moves. Files and uncommitted changes stay on the original Computer. A fresh native session will use the selected destination checkout.',
            )
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-4">
          <Button variant="secondary" disabled={busy} onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button className="min-h-10 grow" disabled={busy || !ready} onClick={() => void submit()}>
            {busy ? t('Preparing destination…') : t('Move task')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 px-5 pt-3 pb-2 text-sm text-secondary">
        {notice && <Note alert>{notice}</Note>}
        {destination.projects.length ? (
          <>
            <label className="grid gap-1">
              {t('Destination project')}
              <select
                className={control}
                aria-label={t('Destination project')}
                value={projectId}
                disabled={busy}
                onChange={(event) => {
                  setProjectId(event.target.value)
                  setSelection({ mode: 'root' })
                }}
              >
                <option value="">{t('Choose a Project')}</option>
                {destination.projects.map((row) => (
                  <option value={row.id} key={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </label>
            {project && (
              <>
                <p className="break-all rounded-lg bg-surface-sunken px-3 py-2 font-mono text-xs text-secondary">
                  {project.rootPath}
                </p>
                {same && destination.pending && (
                  <p>{t('Resume the previously prepared destination with the same request.')}</p>
                )}
                <label className="grid gap-1">
                  {t('Destination workspace')}
                  <select
                    className={control}
                    aria-label={t('Destination workspace')}
                    value={selection.mode}
                    disabled={busy || options.isPending}
                    onChange={(event) => choose(event.target.value as WorkspaceSelection['mode'])}
                  >
                    <option value="root">{t('Current checkout')}</option>
                    <option
                      value="worktree"
                      disabled={!options.data?.canWorktree && selection.mode !== 'worktree'}
                    >
                      {t('New worktree')}
                    </option>
                    <option
                      value="existing"
                      disabled={!worktrees.length && selection.mode !== 'existing'}
                    >
                      {t('Existing worktree')}
                    </option>
                  </select>
                </label>
                {selection.mode === 'worktree' &&
                  (options.data?.repositories?.length ? (
                    <RepositoryBaseRefs
                      repositories={options.data.repositories}
                      baseRefs={selection.baseRefs}
                      disabled={busy}
                      defaultLabel={t('Source HEAD')}
                      onChange={(baseRefs) => setSelection({ mode: 'worktree', baseRefs })}
                    />
                  ) : (
                    <label className="grid gap-1">
                      {t('Base reference')}
                      <select
                        className={control}
                        aria-label={t('Base reference')}
                        value={selection.baseRef ?? 'HEAD'}
                        disabled={busy || !options.data}
                        onChange={(event) =>
                          setSelection({ mode: 'worktree', baseRef: event.target.value })
                        }
                      >
                        <option value="HEAD">HEAD</option>
                        {selection.baseRef &&
                          selection.baseRef !== 'HEAD' &&
                          !options.data?.refs.includes(selection.baseRef) && (
                            <option value={selection.baseRef}>{selection.baseRef}</option>
                          )}
                        {options.data?.refs.map((ref) => (
                          <option value={ref} key={ref}>
                            {ref}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                {selection.mode === 'existing' && (
                  <label className="grid gap-1">
                    {t('Existing worktree')}
                    <select
                      className={control}
                      aria-label={t('Existing worktree')}
                      value={selection.path}
                      disabled={busy || !options.data}
                      onChange={(event) =>
                        setSelection({ mode: 'existing', path: event.target.value })
                      }
                    >
                      {!worktrees.some((row) => row.path === selection.path) && (
                        <option value={selection.path}>{selection.path}</option>
                      )}
                      {worktrees.map((row) => (
                        <option key={row.path} value={row.path}>
                          {row.branch ?? row.path}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {options.isError && (
                  <p>
                    {t(
                      'Could not inspect the destination Computer. Check its connection and try again.',
                    )}
                  </p>
                )}
              </>
            )}
          </>
        ) : (
          <p>
            {t(
              'Register another accessible Project on this Computer first. Your workspace is unchanged.',
            )}
          </p>
        )}
      </div>
    </RuntimeModal>
  )
}
