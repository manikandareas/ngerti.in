import { useQuery } from '@tanstack/react-query'
import { ArrowUp, CircleAlert, Folder, Loader2, RefreshCw, Search } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import {
  workspaceFiles,
  workspaceBindingQueryKey,
  workspaceSearch,
} from '../../../lib/projectWorkspace'
import { Plus, Search as Find } from '../../code/icons'
import { Empty } from '../../secondary-sidebar/rows'
import { Button } from '../../ui/button'
import { IconButton } from '../../ui/icon-button'
import { Input } from '../../ui/input'

import { FileDialog } from './WorkspaceFileDialog'
import { WorkspaceFileRows, WorkspaceFileSearch } from './WorkspaceFileRows'
import { rememberWorkspaceSearch, workspaceSearchState } from './workspaceSearchState'

import type { WorkspaceFileEntry } from './WorkspaceFileRows'
import type { WorkspaceBinding } from '../../../lib/projectWorkspace'

type Props = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  onReference?: (path: string) => void
  fullPane?: boolean
  contentSearch?: boolean
  active?: boolean
  onOpenFile?: (path: string, line?: number, column?: number, keep?: boolean) => void
  searchScope?: string
  initialSearch?: string
  initialFolder?: string
  onFolder?: (folder: string) => void
}

export function WorkspaceFiles({
  teamId,
  sessionId,
  binding,
  onReference,
  fullPane = false,
  contentSearch = false,
  active: visible = true,
  onOpenFile,
  searchScope,
  initialSearch,
  initialFolder,
  onFolder,
}: Props) {
  const [folder, changeFolder] = useState(initialFolder ?? '')
  const setFolder = (path: string) => {
    changeFolder(path)
    onFolder?.(path)
  }
  const [initial] = useState(() => workspaceSearchState(searchScope, initialSearch))
  const [searchDraft, setSearchDraft] = useState(initial.draft)
  const [search, setSearch] = useState(initial.query)
  const listRef = useRef<HTMLDivElement>(null)
  const position = useRef(initial.scroll)
  const previous = useRef({ search, folder })
  const [selected, setSelected] = useState<{ path: string; create: boolean } | null>(null)
  const [newName, setNewName] = useState<string | null>(null)
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const list = useQuery({
    queryKey: [...base, 'files', folder],
    queryFn: () => workspaceFiles(teamId, sessionId, folder, binding),
    enabled: visible && !search && !contentSearch,
    refetchInterval: 8_000,
    retry: false,
  })
  const matches = useQuery({
    queryKey: [...base, 'search', contentSearch, search],
    queryFn: ({ signal }) =>
      workspaceSearch(teamId, sessionId, search, binding, contentSearch, signal),
    enabled: visible && Boolean(search),
    retry: false,
  })
  const active = search ? matches : list
  const inputRef = useRef<HTMLInputElement>(null)
  const entries: WorkspaceFileEntry[] | undefined = search
    ? matches.data?.entries.map((entry) => ({ ...entry, name: entry.path }))
    : list.data?.entries.map((entry) => ({
        ...entry,
        path: folder ? `${folder}/${entry.name}` : entry.name,
      }))
  const populated = Boolean(entries?.length)

  useLayoutEffect(() => {
    if (!searchScope) return
    if (previous.current.search !== search || previous.current.folder !== folder) {
      position.current = 0
      previous.current = { search, folder }
    }
    if (visible && populated && listRef.current) listRef.current.scrollTop = position.current
    rememberWorkspaceSearch(searchScope, {
      query: search,
      draft: searchDraft,
      scroll: position.current,
    })
  }, [visible, populated, searchScope, search, searchDraft, folder])

  const choose = (
    path: string,
    kind: 'file' | 'directory',
    line?: number,
    column?: number,
    keep?: boolean,
  ) => {
    if (kind === 'directory') {
      setFolder(path)
      setSearch('')
      setSearchDraft('')
    } else if (onOpenFile) onOpenFile(path, line, column, keep)
    else setSelected({ path, create: false })
  }

  return (
    <div
      className={
        contentSearch
          ? 'flex min-h-0 min-w-0 flex-1 flex-col text-xs text-secondary'
          : fullPane
            ? 'ssr-stack flex min-h-0 flex-1 flex-col gap-2 pt-3 pb-4'
            : 'flex min-w-0 flex-col gap-1'
      }
    >
      <WorkspaceFileSearch
        inputRef={inputRef}
        listRef={listRef}
        contentSearch={contentSearch}
        keyboardNavigation={Boolean(onOpenFile)}
        search={search}
        searchDraft={searchDraft}
        setSearch={setSearch}
        setSearchDraft={setSearchDraft}
        busy={matches.isFetching}
        refetch={() => void matches.refetch()}
      />
      {!contentSearch && (
        <div className="flex items-center gap-1 py-1 text-xs text-secondary">
          {search ? (
            <Button
              variant="ghost"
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
              <IconButton
                label={t('Parent folder')}
                disabled={!folder}
                icon={<ArrowUp />}
                onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}
              />
              <span className="flex-1 truncate" title={folder || binding.path}>
                {folder || (fullPane ? binding.path.split('/').findLast(Boolean) : '/')}
              </span>
              {fullPane && (
                <IconButton
                  label={t('Refresh')}
                  onClick={() => void active.refetch()}
                  icon={<RefreshCw />}
                />
              )}
              <IconButton label={t('New file')} icon={<Plus />} onClick={() => setNewName('')} />
            </>
          )}
        </div>
      )}
      {newName !== null && (
        <form
          className="flex gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (!newName.trim() || newName.includes('/') || newName === '.' || newName === '..')
              return
            setSelected({ path: folder ? `${folder}/${newName}` : newName, create: true })
            setNewName(null)
          }}
        >
          <Input
            autoFocus
            aria-label={t('New file name')}
            className="flex-1"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="file.ts"
            required
          />
          <Button size="sm" type="submit">
            {t('Create')}
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setNewName(null)}>
            {t('Cancel')}
          </Button>
        </form>
      )}
      {contentSearch && !search ? (
        <Empty
          icon={<Find />}
          title={t('Search project content')}
          note={t('Enter text and press Return to find it in this checkout.')}
        />
      ) : entries?.length ? (
        <div
          ref={listRef}
          onScroll={(event) => {
            if (!visible || !searchScope) return
            position.current = event.currentTarget.scrollTop
            rememberWorkspaceSearch(searchScope, {
              query: search,
              draft: searchDraft,
              scroll: position.current,
            })
          }}
          className={
            contentSearch
              ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-3 scrollbar-thin'
              : fullPane
                ? 'ssr-group min-h-0 flex-1 overflow-y-auto'
                : 'max-h-64 overflow-y-auto'
          }
        >
          <WorkspaceFileRows
            entries={entries}
            query={contentSearch ? search : undefined}
            choose={choose}
            focusSearch={() => inputRef.current?.focus()}
          />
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
        <p className={contentSearch ? 'px-3 py-2 text-xs text-tertiary' : 'text-xs text-tertiary'}>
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
