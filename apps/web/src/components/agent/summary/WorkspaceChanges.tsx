import { useQuery } from '@tanstack/react-query'
import { FileDiff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../electron/atlas/error.ts'
import {
  workspaceDiff,
  workspaceGit,
  workspacePatch,
  workspaceBindingQueryKey,
  workspaceRuns,
  workspaceRestores,
} from '../../../lib/projectWorkspace'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { WorkspaceRestoreDialog } from './WorkspaceRestoreDialog'
import { SummaryRow } from './ChatSummaryRows'
import type {
  DiffSelection,
  RestoreSource,
  WorkspaceRun,
  WorkspaceBinding,
} from '../../../lib/projectWorkspace'

const selectClass =
  'w-full min-w-0 rounded-md border border-line-control bg-surface px-2 py-1.5 text-xs'
const runStatus = (state: WorkspaceRun['state']) =>
  ({
    capturing: t('Capturing checkout'),
    awaiting_end: t('Run is in progress'),
    pending: t('Waiting for native confirmation'),
    ready: t('Ready'),
    partial: t('Some repositories unavailable'),
    unavailable: t('Checkpoint unavailable'),
    failed: t('Checkpoint capture failed'),
  })[state]

export function WorkspaceChanges({
  teamId,
  sessionId,
  binding,
  initial,
  repository,
  retained = false,
  workspaceId,
  workspacePath,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  initial?: DiffSelection
  repository?: string
  retained?: boolean
  workspaceId?: string
  workspacePath?: string
}) {
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const [mode, setMode] = useState<DiffSelection['mode']>(
    retained ? 'run' : (initial?.mode ?? 'working'),
  )
  const [runRepository, setRunRepository] = useState<string | undefined>()
  const [runId, setRunId] = useState(initial?.runId ?? '')
  const [baseRef, setBaseRef] = useState(initial?.baseRef ?? '')
  const [commit, setCommit] = useState(initial?.commit ?? '')
  const [selected, setSelected] = useState<DiffSelection | null>(null)
  const [restore, setRestore] = useState<RestoreSource | null>(null)
  const previousRepository = useRef(repository)
  useEffect(() => {
    if (previousRepository.current !== undefined && previousRepository.current !== repository) {
      setBaseRef('')
      setCommit('')
    }
    previousRepository.current = repository
  }, [repository])

  const restores = useQuery({
    queryKey: [...base, 'restores'],
    queryFn: () => workspaceRestores(teamId, sessionId),
    enabled: !retained && mode === 'run',
    retry: false,
  })
  const git = useQuery({
    queryKey: [...base, 'git', repository],
    queryFn: () => workspaceGit(teamId, sessionId, repository),
    retry: false,
    enabled: !retained,
    refetchInterval: 8_000,
  })
  const runs = useQuery({
    queryKey: [...base, 'runs'],
    queryFn: () => workspaceRuns(teamId, sessionId),
    refetchInterval: 4_000,
    retry: false,
  })
  const currentRun = runs.data?.find((row) => row.id === (runId || runs.data?.[0]?.id))
  const historical = Boolean(
    currentRun && (currentRun.workspaceId !== workspaceId || currentRun.path !== workspacePath),
  )
  const runRepositories = currentRun?.repositories ?? []
  const selectedRunRepository =
    runRepositories.find((row) => row.relativePath === runRepository)?.relativePath ??
    runRepositories.find((row) => row.relativePath === repository)?.relativePath ??
    runRepositories[0]?.relativePath
  const selectedState = (run: WorkspaceRun) =>
    run.id === currentRun?.id && selectedRunRepository && ['ready', 'partial'].includes(run.state)
      ? (run.repositories?.find((row) => row.relativePath === selectedRunRepository)?.state ??
        'unavailable')
      : run.state
  const runReady = Boolean(currentRun && selectedState(currentRun) === 'ready')
  const repo = git.data?.available ? git.data : undefined
  const selectedBase = baseRef || repo?.baseCommit || ''
  const selectedCommit = commit || repo?.history[0]?.commit || ''
  const selection: DiffSelection = {
    mode,
    repository: mode === 'run' ? selectedRunRepository : repository,
    ...(mode === 'run' ? { runId: currentRun?.id } : {}),
    ...(mode === 'branch' ? { baseRef: selectedBase } : {}),
    ...(mode === 'commit' ? { commit: selectedCommit } : {}),
  }
  const enabled =
    mode === 'run'
      ? runReady
      : mode === 'branch'
        ? Boolean(repo && selectedBase)
        : mode === 'commit'
          ? Boolean(repo && selectedCommit)
          : Boolean(repo)
  const diff = useQuery({
    queryKey: [...base, 'diff', selection],
    queryFn: () => workspaceDiff(teamId, sessionId, selection),
    enabled,
    retry: false,
    refetchInterval: mode === 'working' || mode === 'staged' || mode === 'unstaged' ? 7_000 : false,
  })
  return (
    <div className="grid gap-2 text-xs">
      <select
        aria-label={t('Diff source')}
        className={selectClass}
        value={mode}
        onChange={(event) => setMode(event.target.value as DiffSelection['mode'])}
      >
        {!retained && (
          <>
            <option value="working">{t('Working tree')}</option>
            <option value="staged">{t('Staged')}</option>
            <option value="unstaged">{t('Unstaged')}</option>
            <option value="branch">{t('Branch changes')}</option>
            <option value="commit">{t('Commit')}</option>
          </>
        )}
        <option value="run">{t('Run checkpoint')}</option>
      </select>
      {mode === 'run' && (
        <>
          <select
            aria-label={t('Choose run')}
            className={selectClass}
            value={currentRun?.id ?? ''}
            onChange={(event) => {
              setRunId(event.target.value)
              setRunRepository(undefined)
            }}
          >
            {!runs.data?.length && <option value="">{t('No captured runs')}</option>}
            {runs.data?.map((row) => (
              <option key={row.id} value={row.id}>
                {new Date(row.createdAt).toLocaleString()} ·{' '}
                {row.origin === 'runtime' ? t('Runtime started') + ' · ' : ''}
                {runStatus(selectedState(row))}
              </option>
            ))}
          </select>
          {runRepositories.length > 0 && (
            <label className="grid gap-1">
              {t('Run repository')}
              <select
                aria-label={t('Run repository')}
                className={selectClass}
                value={selectedRunRepository ?? ''}
                onChange={(event) => setRunRepository(event.target.value)}
              >
                {runRepositories.map((row) => (
                  <option key={row.relativePath} value={row.relativePath}>
                    {row.relativePath}
                  </option>
                ))}
              </select>
            </label>
          )}
          {historical && currentRun && (
            <p className="text-tertiary break-all" title={currentRun.path}>
              {t('Previous workspace · review only')}
            </p>
          )}
          {currentRun && <p className="text-secondary">{runStatus(selectedState(currentRun))}</p>}
          {currentRun?.baselineKind === 'observed' && (
            <p className="text-tertiary">
              {t('Runtime observation · earlier edits may be missing. Review only.')}
            </p>
          )}
          {currentRun?.endKind === 'recovered_observed' && (
            <p className="text-tertiary">
              {t('End checkpoint recovered later · may include edits after the run.')}
            </p>
          )}
          {currentRun?.reason === 'runtime_baseline_late' && (
            <p className="text-tertiary">
              {t('The runtime finished before a baseline could be observed.')}
            </p>
          )}
          {currentRun?.reason === 'runtime_execution_changed' && (
            <p className="text-tertiary">
              {t('The original native execution could no longer be confirmed.')}
            </p>
          )}
          {currentRun && runReady && (
            <>
              <p className="text-tertiary">
                {t('Observed checkout changes may include edits from users or other tools.')}
              </p>
              {!retained && !historical && currentRun.baselineKind !== 'observed' && (
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setRestore({
                        source: 'run',
                        runId: currentRun.id,
                        stage: 'start',
                        repository: selectedRunRepository,
                      })
                    }
                  >
                    {t('Restore before run')}
                  </Button>
                  {currentRun.endKind !== 'recovered_observed' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setRestore({
                          source: 'run',
                          runId: currentRun.id,
                          stage: 'end',
                          repository: selectedRunRepository,
                        })
                      }
                    >
                      {t('Restore after run')}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
          {!retained &&
            !historical &&
            restores.data
              ?.filter(
                (row) =>
                  row.workspaceId === workspaceId &&
                  row.workspacePath === workspacePath &&
                  row.repository === selectedRunRepository &&
                  (row.status === 'succeeded' || row.status === 'failed'),
              )
              .map((row) => (
                <Button
                  key={row.id}
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setRestore({
                      source: 'backup',
                      restoreId: row.id,
                      repository: selectedRunRepository,
                    })
                  }
                >
                  {t('Recovery checkpoint')} · {new Date(row.createdAt).toLocaleString()}
                </Button>
              ))}
        </>
      )}
      {mode === 'branch' && (
        <select
          aria-label={t('Diff base reference')}
          className={selectClass}
          value={selectedBase}
          onChange={(event) => setBaseRef(event.target.value)}
        >
          <option value="">{t('Choose base reference')}</option>
          {repo?.baseCommit && (
            <option value={repo.baseCommit}>
              {t('Workspace base')} ({repo.baseCommit.slice(0, 7)})
            </option>
          )}
          {repo?.refs.map((ref) => (
            <option key={ref} value={ref}>
              {ref.replace(/^refs\/(heads|remotes|tags)\//, '')}
            </option>
          ))}
        </select>
      )}
      {mode === 'commit' && (
        <select
          aria-label={t('Choose commit')}
          className={selectClass}
          value={selectedCommit}
          onChange={(event) => setCommit(event.target.value)}
        >
          {repo?.history.map((item) => (
            <option key={item.commit} value={item.commit}>
              {item.commit.slice(0, 7)} · {item.title}
            </option>
          ))}
        </select>
      )}
      {enabled &&
        (diff.isPending ? (
          <p className="text-secondary">{t('Reading changes…')}</p>
        ) : diff.isError ? (
          <p className="text-secondary">{atlasErrorInfo(diff.error).message}</p>
        ) : (
          <>
            <div className="max-h-64 overflow-y-auto">
              {diff.data?.files.map((file) => (
                <SummaryRow
                  key={file.path}
                  icon={<FileDiff className="size-3.5" />}
                  label={file.path}
                  title={file.oldPath ? file.oldPath + ' → ' + file.path : file.path}
                  note={
                    file.binary ? (
                      t('Binary')
                    ) : (
                      <span className="font-mono">
                        {file.added != null ? '+' + file.added + ' −' + file.removed : file.status}
                      </span>
                    )
                  }
                  onClick={() => setSelected({ ...selection, path: file.path })}
                />
              ))}
            </div>
            {!diff.data?.files.length && <p className="text-secondary">{t('No changes')}</p>}
            {diff.data?.truncated && (
              <p className="text-tertiary">{t('Change list is truncated')}</p>
            )}
          </>
        ))}
      {!repo && git.isSuccess && mode !== 'run' && (
        <p className="text-secondary">{t('Git diff is unavailable for this workspace.')}</p>
      )}
      {restore && (
        <WorkspaceRestoreDialog
          teamId={teamId}
          sessionId={sessionId}
          source={restore}
          onClose={() => setRestore(null)}
        />
      )}
      {selected && (
        <PatchDialog
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          selection={selected}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}

function PatchDialog({
  binding,
  teamId,
  sessionId,
  selection,
  onClose,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  selection: DiffSelection
  onClose: () => void
}) {
  const query = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'patch', selection],
    queryFn: () => workspacePatch(teamId, sessionId, selection),
    retry: false,
  })
  const patch = query.data?.patch ?? ''
  const lines = patch.split('\n')
  return (
    <Modal open onClose={onClose} title={selection.path ?? t('Diff')} width={900}>
      <div className="p-4">
        {query.isError ? (
          <p className="text-sm text-secondary">{atlasErrorInfo(query.error).message}</p>
        ) : query.isPending ? (
          <p className="text-sm text-secondary">{t('Reading patch…')}</p>
        ) : (
          <pre className="max-h-[65vh] overflow-auto rounded-lg border border-line-control bg-surface p-3 text-xs leading-5 text-main">
            {lines.length <= 1800
              ? lines.map((line, index) => (
                  <span
                    key={index}
                    className={
                      line.startsWith('+') && !line.startsWith('+++')
                        ? 'text-green-600 dark:text-green-400'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'text-red-600 dark:text-red-400'
                          : line.startsWith('@@')
                            ? 'text-tertiary'
                            : undefined
                    }
                  >
                    {line}
                    {'\n'}
                  </span>
                ))
              : patch}
          </pre>
        )}
        {query.data?.truncated && (
          <p className="mt-2 text-xs text-tertiary">{t('Patch is limited to 256 KiB.')}</p>
        )}
      </div>
    </Modal>
  )
}
