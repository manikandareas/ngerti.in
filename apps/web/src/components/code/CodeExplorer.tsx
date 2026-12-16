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
import { PixelGlyph } from './PixelGlyph'
import { gitEntries, parentsOf } from './codeTreePaths'

import type { UseQueryResult } from '@tanstack/react-query'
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

// Keep the directory data stable when only fetching flags or unrelated panel state change.
function combineFolders(rows: UseQueryResult<Awaited<ReturnType<typeof workspaceFiles>>>[]) {
  return {
    pages: rows.map((row) => row.data),
    loading: rows.some((row) => row.isFetching),
    error: rows.find((row) => row.isError)?.error,
    refresh: rows.map((row) => row.refetch),
  }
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
  const listing = useQueries({
    combine: combineFolders,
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
  const loading = search ? matches.isFetching : listing.loading
  const error = search ? matches.error : listing.error
  const truncated = search ? matches.data?.truncated : listing.pages.some((page) => page?.truncated)
  const results = search ? matches.data : undefined
  const searching = Boolean(search)
  const { paths, parents } = useMemo(() => {
    const paths: string[] = []
    const add = (path: string, directory: boolean) => {
      if (checkoutPath(path)) paths.push(directory ? path + '/' : path)
    }

    if (searching) {
      for (const row of results?.entries ?? []) add(row.path, row.kind === 'directory')
      const parents = [...new Set(paths.flatMap(parentsOf))]

      return { paths: [...new Set([...parents, ...paths])], parents }
    }
    for (const [i, page] of listing.pages.entries()) {
      const prefix = folders[i] ? folders[i] + '/' : ''

      for (const row of page?.entries ?? []) add(prefix + row.name, row.kind === 'directory')
    }

    return { paths, parents: [] }
  }, [searching, results, listing.pages, folders])
  const status = useMemo(() => gitEntries(git?.files ?? [], repository), [git?.files, repository])
  const [searchFolders, setSearchFolders] = useState<string[]>()
  const chooseFolder = (path: string) => {
    setMemory((prev) => ({ ...prev, folder: path }))
    props.onFolder?.(path)
  }
  const refresh = () => {
    if (search) void matches.refetch()
    else for (const refetch of listing.refresh) void refetch()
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
        <p role="status" className="flex flex-col items-center gap-2 px-3 py-6 text-tertiary">
          {!error && <PixelGlyph name="folder" busy={loading} />}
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
          paths={paths}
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
