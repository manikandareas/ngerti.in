import { useQueries, useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { checkoutPath } from '../../app/workspace/code/codeTabs'
import { t } from '../../i18n'
import {
  workspaceBindingQueryKey,
  workspaceFiles,
  workspaceSearch,
} from '../../lib/projectWorkspace'
import { useDebouncedValue } from '../agent/panel/historyPageHooks'
import { FileDialog } from '../agent/summary/WorkspaceFileDialog'
import { Button } from '../ui/button'

import { CodeExplorerToolbar } from './CodeExplorerToolbar'
import { CodeTree } from './CodeTree'
import { gitEntries, parentsOf } from './codeTreePaths'

import type { WorkspaceBinding, WorkspaceGit } from '../../lib/projectWorkspace'
import type { Dispatch, SetStateAction } from 'react'

export type ExplorerState = {
  expanded?: string[]
  revealed?: string
  search?: string
  folder?: string
}
export type ExplorerProps = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  memory: ExplorerState
  setMemory: Dispatch<SetStateAction<ExplorerState>>
  repository?: string
  git?: Extract<WorkspaceGit, { available: true }>
  onOpenFile: (path: string, line?: number, column?: number, keep?: boolean) => void
  attach: (text: string) => void
  onSearch?: (query: string) => void
  onFolder?: (path: string) => void
  selected?: string
  folder?: string
}

export function CodeExplorer(props: ExplorerProps) {
  const { teamId, sessionId, binding, git, repository, memory, selected, onOpenFile, onSearch } =
    props
  const { setMemory } = props
  const folder = props.folder ?? memory.folder ?? ''
  const expanded = useMemo(() => {
    const paths = memory.expanded ?? (folder ? parentsOf(`${folder}/`) : [])

    if (!selected || memory.revealed === selected) return paths

    return [...new Set([...paths, ...parentsOf(selected)])]
  }, [memory.expanded, memory.revealed, selected, folder])
  const setExpanded = (paths: string[]) =>
    setMemory((prev) => ({ ...prev, expanded: paths, revealed: selected }))
  const draft = memory.search ?? ''
  const setDraft = (search: string) => setMemory((prev) => ({ ...prev, search }))
  const [create, setCreate] = useState<string>()
  const focusTree = useRef<() => void>(null)
  const term = useDebouncedValue(draft.trim(), 180)
  const search = draft.trim() ? term : ''
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const folders = useMemo(() => {
    const open = new Set(expanded)

    return [
      '',
      ...expanded
        .filter((path) => parentsOf(path).every((parent) => open.has(parent)))
        .map((path) => path.slice(0, -1)),
    ]
  }, [expanded])
  const queries = useQueries({
    queries: folders.map((path) => ({
      queryKey: [...base, 'files', path],
      queryFn: () => workspaceFiles(teamId, sessionId, path, binding),
      enabled: !search,
      staleTime: 8_000,
      retry: false,
    })),
  })
  const matches = useQuery({
    queryKey: [...base, 'search', false, search],
    queryFn: ({ signal }) => workspaceSearch(teamId, sessionId, search, binding, false, signal),
    enabled: Boolean(search),
    retry: false,
  })
  const live = search ? [matches] : queries
  const loading = live.some((query) => query.isFetching)
  const error = live.find((query) => query.isError)?.error
  const truncated = live.some((query) => query.data?.truncated)
  const entries = search
    ? (matches.data?.entries ?? [])
    : queries.flatMap(
        (query, i) =>
          query.data?.entries.map((row) => ({
            path: folders[i] ? `${folders[i]}/${row.name}` : row.name,
            kind: row.kind,
          })) ?? [],
      )
  const paths = entries
    .filter((entry) => checkoutPath(entry.path))
    .map((entry) => entry.path + (entry.kind === 'directory' ? '/' : ''))
  const status = useMemo(() => gitEntries(git?.files ?? [], repository), [git, repository])
  const [searchFolders, setSearchFolders] = useState<string[]>()
  const parents = search ? [...new Set(paths.flatMap(parentsOf))] : []
  const chooseFolder = (path: string) => {
    setMemory((prev) => ({ ...prev, folder: path }))
    props.onFolder?.(path)
  }
  const refresh = () => {
    for (const row of live) void row.refetch()
  }

  const openFile = (path: string, keep: boolean) => {
    if (!checkoutPath(path)) return
    setMemory((prev) => ({ ...prev, folder: path.split('/').slice(0, -1).join('/') }))
    onOpenFile(path, undefined, undefined, keep)
  }

  return (
    <div className="code-explorer flex min-h-0 min-w-0 flex-1 flex-col text-xs text-secondary">
      <CodeExplorerToolbar
        draft={draft}
        setDraft={(value) => {
          setDraft(value)
          setSearchFolders(undefined)
        }}
        selected={selected}
        folder={folder}
        expanded={Boolean(expanded.length)}
        collapse={() => {
          setExpanded([])
          chooseFolder('')
        }}
        loading={loading}
        refresh={refresh}
        onSearch={onSearch}
        focusTree={() => focusTree.current?.()}
        openFirst={(keep) => {
          if (!search || search !== draft.trim()) return
          const first = paths.find((path) => !path.endsWith('/'))

          if (first) openFile(first, keep)
        }}
        onCreate={setCreate}
      />
      {error ? (
        <Button
          variant="plain"
          className="px-3 py-2 text-left text-status-danger"
          onClick={refresh}
        >
          {atlasErrorInfo(error).message} {t('Retry')}
        </Button>
      ) : null}
      {truncated && (
        <p className="px-3 py-1 text-tertiary">
          {t('Showing a limited result. Narrow the folder or search.')}
        </p>
      )}
      {!paths.length ? (
        <p role="status" className="px-3 py-3 text-tertiary">
          {loading
            ? t('Loading files…')
            : error
              ? null
              : search
                ? t('No matching files')
                : t('This folder is empty')}
        </p>
      ) : (
        <CodeTree
          key={search ? 'results' : 'files'}
          label={t('Workspace files')}
          paths={search ? [...new Set([...parents, ...paths])] : paths}
          status={status}
          selected={selected}
          expanded={search ? (searchFolders ?? parents) : expanded}
          onExpanded={search ? setSearchFolders : setExpanded}
          onFolder={chooseFolder}
          onOpen={openFile}
          focusTree={focusTree}
          compactPaths={Boolean(search)}
        />
      )}
      {create && (
        <FileDialog
          teamId={teamId}
          sessionId={sessionId}
          binding={binding}
          path={create}
          create
          onReference={props.attach}
          onClose={() => {
            setCreate(undefined)
            refresh()
          }}
        />
      )}
    </div>
  )
}
