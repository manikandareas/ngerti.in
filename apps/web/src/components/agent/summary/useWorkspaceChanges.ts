import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import {
  workspaceDiff,
  workspaceGit,
  workspaceBindingQueryKey,
  workspaceRuns,
  workspaceRestores,
} from '../../../lib/projectWorkspace'

import type {
  DiffSelection,
  RestoreSource,
  WorkspaceRun,
  WorkspaceBinding,
} from '../../../lib/projectWorkspace'

export function useWorkspaceChanges({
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
    enabled: active && mode === 'run' && Boolean(runId) && runs.isSuccess && !recent,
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

  return {
    teamId,
    sessionId,
    binding,
    retained,
    workspaceId,
    workspacePath,
    inline,
    onOpenFile,
    onQuote,
    active,
    initialHunk,
    onHunk,
    mode,
    setMode,
    setRunRepository,
    runId,
    setRunId,
    setBaseRef,
    setCommit,
    selected,
    setSelected,
    focus,
    choose,
    restore,
    setRestore,
    restores,
    git,
    runs,
    older,
    currentRun,
    options,
    historical,
    runRepositories,
    selectedRunRepository,
    selectedState,
    runReady,
    repo,
    selectedBase,
    selectedCommit,
    selection,
    enabled,
    diff,
  }
}

export type WorkspaceChangesModel = ReturnType<typeof useWorkspaceChanges>
