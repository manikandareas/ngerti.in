import { Virtualizer } from '@pierre/diffs/react'
import { useQueryClient } from '@tanstack/react-query'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { workspaceBindingQueryKey } from '../../lib/projectWorkspace'
import { RunChanges } from '../agent/summary/RunChanges'
import { useWorkspaceChanges } from '../agent/summary/useWorkspaceChanges'
import { WorkspaceRestoreDialog } from '../agent/summary/WorkspaceRestoreDialog'
import { Button } from '../ui/button'

import { ChangeSearch } from './ChangeSearch'
import { CodeDiffToolbar } from './CodeDiffToolbar'
import { CodePatch } from './CodePatch'
import { ChangedFiles } from './CodeTreePane'
import { FileDiff } from './icons'
import { PatchToolbar } from './PatchToolbar'

import type { DiffView } from './CodeDiffToolbar'
import type { GitChange } from '../../lib/projectWorkspace'
import type { WorkspaceChangesModel } from '../agent/summary/useWorkspaceChanges'

const isTest = (path: string) =>
  /(?:^|\/)(?:__tests__|tests?|specs?|__snapshots__|e2e)\//i.test(path) ||
  /(?:^|[./_-])(?:tests?|spec)\.[^/]+$/i.test(path) ||
  /(?:^|\/)test_[^/]+\.py$|Test\.java$/i.test(path)

const empty: GitChange[] = []

export function CodeDiff(props: Parameters<typeof useWorkspaceChanges>[0]) {
  const changes = useWorkspaceChanges(props)
  const [view, setView] = useState<DiffView>(() => ({
    split: readAccountStorage('ngertiin.code.diff.split') === 'true',
    wrap: readAccountStorage('ngertiin.code.diff.wrap') !== 'false',
    tree: readAccountStorage('ngertiin.code.diff.tree') === 'true',
    hideTests: false,
    options: { context: '3' },
  }))
  const update = (patch: Partial<DiffView>) => {
    for (const key of ['split', 'wrap', 'tree'] as const)
      if (patch[key] !== undefined)
        writeAccountStorage(`ngertiin.code.diff.${key}`, String(patch[key]))
    setView((prev) => ({ ...prev, ...patch }))
  }

  return (
    <DiffList
      key={JSON.stringify(changes.selection)}
      changes={changes}
      view={view}
      update={update}
    />
  )
}

function DiffList({
  changes,
  view,
  update,
}: {
  changes: WorkspaceChangesModel
  view: DiffView
  update: (patch: Partial<DiffView>) => void
}) {
  const {
    active,
    teamId,
    sessionId,
    binding,
    git,
    diff,
    selected,
    choose,
    selection,
    mode,
    restore,
    setRestore,
  } = changes
  const client = useQueryClient()
  const list = useRef<HTMLDivElement>(null)
  const [finding, setFinding] = useState(false)
  const [all, setAll] = useState<boolean>()
  const [toggled, setToggled] = useState<Set<string>>(() => new Set())
  const [reveal, setReveal] = useState(() => (selected?.path ? { path: selected.path } : undefined))
  const original = changes.enabled ? (diff.data?.files ?? empty) : empty
  const tests = useMemo(() => original.filter((row) => isTest(row.path)).length, [original])
  const files = useMemo(
    () =>
      view.hideTests
        ? original.filter((row) => !isTest(row.path) || selected?.path === row.path)
        : original,
    [view.hideTests, original, selected?.path],
  )
  const [initialPath] = useState(selected?.path)
  const expandedByDefault = all ?? (original.length <= 6 && !initialPath)

  function expanded(path: string) {
    const initial = all === undefined && path === initialPath ? true : expandedByDefault

    return toggled.has(path) ? !initial : initial
  }
  const collapsed = !files.some((row) => expanded(row.path))
  const toggle = (path: string) => {
    setToggled((previous) => {
      const next = new Set(previous)

      if (next.has(path)) next.delete(path)
      else next.add(path)

      return next
    })
  }
  const jump = (path: string, match?: WorkspaceChangesModel['focus']) => {
    if (!expanded(path)) toggle(path)
    choose({ ...selection, path }, match)
    setReveal({ path })
    if (list.current && list.current.clientWidth < 416) update({ tree: false })
  }

  useLayoutEffect(() => {
    if (!active || !reveal || !files.length) return
    const header = list.current?.querySelector<HTMLElement>(
      `[data-diff-path="${CSS.escape(reveal.path)}"]`,
    )

    if (!header) return
    header.scrollIntoView({ block: 'start' })
    setReveal(undefined)
  }, [active, reveal, files])

  const refresh = () => {
    if (!changes.retained) void git.refetch()
    if (mode === 'run') void changes.runs.refetch()
    if (changes.enabled) {
      void diff.refetch()
      void client.invalidateQueries({
        queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'patch', selection],
      })
    }
  }
  const error = mode !== 'run' && git.isError ? git.error : changes.enabled && diff.error
  const message =
    (mode !== 'run' && git.isPending) || (changes.enabled && diff.isPending)
      ? t('Reading changes…')
      : mode !== 'run' && !changes.repo
        ? t('Git diff is unavailable for this workspace.')
        : mode === 'commit' && !changes.selectedCommit
          ? t('No commits')
          : mode === 'branch' && !changes.selectedBase
            ? t('Choose base reference')
            : mode === 'run' && !changes.enabled
              ? undefined
              : original.length
                ? t('All changes are hidden')
                : t('No changes')

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col text-xs text-secondary"
      onKeyDownCapture={(event) => {
        if (
          !event.nativeEvent.isComposing &&
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === 'f' &&
          !event.shiftKey
        ) {
          event.preventDefault()
          event.stopPropagation()
          setFinding(true)
        }
      }}
    >
      <CodeDiffToolbar
        changes={changes}
        files={files}
        view={view}
        update={update}
        tests={tests}
        collapsed={collapsed}
        toggleAll={() => {
          setAll(collapsed)
          setToggled(new Set())
          choose(null)
        }}
        search={() => setFinding(true)}
        refresh={refresh}
      />
      {finding && (
        <ChangeSearch
          key={JSON.stringify(view.options)}
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          selection={selection}
          options={view.options}
          paths={files.filter((file) => !file.binary).map((file) => file.path)}
          close={() => setFinding(false)}
          open={(hit, query) => jump(hit.path, { line: hit.index, query, nonce: Date.now() })}
        />
      )}
      {mode === 'run' && (
        <div className="grid max-h-[40%] shrink-0 grid-cols-1 gap-2 overflow-auto px-3 pb-3">
          <RunChanges changes={changes} />
        </div>
      )}
      {error ? (
        <Button
          variant="plain"
          className="px-3 py-2 text-left text-status-danger"
          onClick={refresh}
        >
          {atlasErrorInfo(error).message} {t('Retry')}
        </Button>
      ) : null}
      {diff.data?.truncated && (
        <p className="px-3 pb-2 text-tertiary">{t('Change list is truncated')}</p>
      )}
      <div ref={list} className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {!files.length ? (
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 text-tertiary">
            {message && !error && (
              <>
                <FileDiff size={20} />
                <span role="status">{message}</span>
              </>
            )}
            {original.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => update({ hideTests: false })}>
                {t('Show test files')}
              </Button>
            )}
          </div>
        ) : (
          <Virtualizer
            className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain scrollbar-thin"
            contentClassName="pb-6"
          >
            {files.map((file) => {
              const open = expanded(file.path)
              const current = selected?.path === file.path
              const header = {
                file,
                open,
                toggle: () => {
                  toggle(file.path)
                  if (!open || current) choose(open ? null : { ...selection, path: file.path })
                },
              }

              return (
                <section key={file.path} data-diff-path={file.path} className="min-w-0">
                  {open ? (
                    <CodePatch
                      header={header}
                      view={view}
                      teamId={teamId}
                      sessionId={sessionId}
                      binding={binding}
                      active={active}
                      selection={{ ...selection, path: file.path }}
                      focus={current ? changes.focus : undefined}
                      initialHunk={current ? changes.initialHunk : undefined}
                      onHunk={(hunk) => {
                        if (!current) choose({ ...selection, path: file.path })
                        changes.onHunk?.(hunk)
                      }}
                      onQuote={changes.onQuote}
                      onOpenFile={
                        changes.retained || (mode === 'run' && changes.historical)
                          ? undefined
                          : changes.onOpenFile
                      }
                    />
                  ) : (
                    <PatchToolbar {...header} />
                  )}
                </section>
              )
            })}
          </Virtualizer>
        )}
        {view.tree && Boolean(files.length) && (
          <ChangedFiles files={files} selected={selected?.path} open={jump} />
        )}
      </div>
      {restore && (
        <WorkspaceRestoreDialog
          teamId={teamId}
          sessionId={sessionId}
          source={restore}
          onClose={() => setRestore(null)}
        />
      )}
    </div>
  )
}
