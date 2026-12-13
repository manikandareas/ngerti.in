import { useQuery } from '@tanstack/react-query'
import { FileDiff } from 'lucide-react'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import {
  workspaceDiff,
  workspaceGit,
  workspacePatch,
  workspaceBindingQueryKey,
  workspaceRuns,
  workspaceRestores,
} from '../../../lib/projectWorkspace'
import { CodePatch } from '../../code/CodePatch'
import { ChangeSearch } from '../../code/ChangeSearch'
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
  inline = false,
  onOpenFile,
  onQuote,
  onSelection,
  active = true,
  initialHunk,
  onHunk,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  initial?: DiffSelection
  repository?: string
  retained?: boolean
  workspaceId?: string
  workspacePath?: string
  inline?: boolean
  initialHunk?: number
  onHunk?: (hunk: number) => void
  active?: boolean
  onSelection?: (selection: DiffSelection, runAt?: number) => void
  onOpenFile?: (path: string, line?: number) => void
  onQuote?: (text: string) => void
}) {
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const [mode, setMode] = useState<DiffSelection['mode']>(
    retained ? 'run' : (initial?.mode ?? 'working'),
  )
  const [runRepository, setRunRepository] = useState<string | undefined>(
    initial?.mode === 'run' ? initial.repository : undefined,
  )
  const [runId, setRunId] = useState(initial?.runId ?? '')
  const [baseRef, setBaseRef] = useState(initial?.baseRef ?? '')
  const [commit, setCommit] = useState(initial?.commit ?? '')
  const [selected, setSelected] = useState<DiffSelection | null>(initial?.path ? initial : null)
  const [focus, setFocus] = useState<{ line: number; query: string; nonce: number }>()

  function choose(
    next: DiffSelection | null,
    match?: { line: number; query: string; nonce: number },
  ) {
    setSelected(next)
    setFocus(match)
    onHunk?.(0)
  }
  const [restore, setRestore] = useState<RestoreSource | null>(null)
  const previousRepository = useRef(repository)

  useEffect(() => {
    if (previousRepository.current !== repository) {
      choose(null)
      setBaseRef('')
      setCommit('')
    }
    previousRepository.current = repository
  }, [repository])

  const restores = useQuery({
    queryKey: [...base, 'restores'],
    queryFn: () => workspaceRestores(teamId, sessionId),
    enabled: active && !retained && mode === 'run',
    retry: false,
  })
  const git = useQuery({
    queryKey: [...base, 'git', repository],
    queryFn: () => workspaceGit(teamId, sessionId, repository),
    retry: false,
    enabled: active && !retained,
    refetchInterval: 8_000,
  })
  const runs = useQuery({
    queryKey: [...base, 'runs'],
    queryFn: () => workspaceRuns(teamId, sessionId),
    enabled: active,
    refetchInterval: 4_000,
    retry: false,
  })
  // Links in Flow and saved tabs may point outside the recent page. Fetch
  // that one checkpoint without silently selecting a more recent turn.
  const recent = runId ? runs.data?.find((row) => row.id === runId) : runs.data?.[0]
  const older = useQuery({
    queryKey: [...base, 'runs', runId],
    queryFn: () => workspaceRuns(teamId, sessionId, runId),
    enabled: active && mode === 'run' && !!runId && runs.isSuccess && !recent,
    retry: false,
  })
  const requested = !recent && runId ? older.data?.find((row) => row.id === runId) : undefined
  const currentRun = recent ?? requested
  const options = requested ? [...(runs.data ?? []), requested] : (runs.data ?? [])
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
  const choice = JSON.stringify({
    ...selection,
    ...(mode === 'run' && !runId ? { runId: undefined } : {}),
    path: selected?.path,
  })
  const runAt = mode === 'run' && runId && currentRun ? Date.parse(currentRun.createdAt) : undefined
  const publishChoice = useStableCallback((value: DiffSelection, at?: number) =>
    onSelection?.(value, at),
  )

  useEffect(() => {
    if (enabled && active) publishChoice(JSON.parse(choice) as DiffSelection, runAt)
  }, [enabled, active, choice, publishChoice, runAt])
  const diff = useQuery({
    queryKey: [...base, 'diff', selection],
    queryFn: () => workspaceDiff(teamId, sessionId, selection),
    enabled: active && enabled,
    retry: false,
    refetchInterval: mode === 'working' || mode === 'staged' || mode === 'unstaged' ? 7_000 : false,
  })

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 text-xs">
      <select
        aria-label={t('Diff source')}
        className={selectClass}
        value={mode === 'run' && !runId ? 'latest' : mode}
        onChange={(event) => {
          const value = event.target.value

          choose(null)
          if (value === 'run' || value === 'latest') {
            setRunId(value === 'latest' ? '' : (currentRun?.id ?? runs.data?.[0]?.id ?? ''))
            setRunRepository(undefined)
            setMode('run')
          } else setMode(value as DiffSelection['mode'])
        }}
      >
        {!retained && (
          <>
            <option value="working">{t('Uncommitted')}</option>
            <option value="staged">{t('Staged')}</option>
            <option value="unstaged">{t('Unstaged')}</option>
            <option value="branch">{t('Changes against base')}</option>
            <option value="commit">{t('Commits')}</option>
          </>
        )}
        <option value="latest">{t('Latest turn')}</option>
        <option value="run" disabled={!options.length}>
          {t('Turn')}
        </option>
      </select>
      {mode === 'run' && (
        <>
          <select
            aria-label={t('Choose run')}
            className={selectClass}
            value={currentRun?.id ?? ''}
            onChange={(event) => {
              choose(null)
              setRunId(event.target.value)
              setRunRepository(undefined)
            }}
          >
            {!currentRun && <option value="">{runId ? t('Turn') : t('No captured runs')}</option>}
            {options.map((row) => (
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
                onChange={(event) => {
                  choose(null)
                  setRunRepository(event.target.value)
                }}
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
          {!currentRun && runId && runs.isSuccess && (
            <p role="status">{older.isPending ? t('Loading…') : t('Checkpoint unavailable')}</p>
          )}
          {runs.isError && <p role="alert">{atlasErrorInfo(runs.error).message}</p>}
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
          onChange={(event) => {
            choose(null)
            setBaseRef(event.target.value)
          }}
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
          onChange={(event) => {
            choose(null)
            setCommit(event.target.value)
          }}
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
            {inline && active && diff.data.files.length > 0 && (
              <ChangeSearch
                key={JSON.stringify(selection)}
                teamId={teamId}
                sessionId={sessionId}
                selection={selection}
                paths={diff.data.files.filter((file) => !file.binary).map((file) => file.path)}
                open={(hit, query) =>
                  choose(
                    { ...selection, path: hit.path },
                    { line: hit.index, query, nonce: Date.now() },
                  )
                }
              />
            )}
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
                        {file.added != null ? `+${file.added} −${file.removed ?? 0}` : file.status}
                      </span>
                    )
                  }
                  onClick={() =>
                    choose(
                      inline && file.path === selected?.path
                        ? null
                        : { ...selection, path: file.path },
                    )
                  }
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
      {selected && inline && enabled && (
        <CodePatch
          key={JSON.stringify({ ...selection, path: selected.path })}
          active={active}
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          selection={{ ...selection, path: selected.path }}
          focus={focus}
          initialHunk={initialHunk}
          onHunk={onHunk}
          onOpenFile={historical || retained ? undefined : onOpenFile}
          onQuote={onQuote}
          onClose={() => choose(null)}
        />
      )}
      {selected && !inline && (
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
                        ? 'text-status-success'
                        : line.startsWith('-') && !line.startsWith('---')
                          ? 'text-status-danger'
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
