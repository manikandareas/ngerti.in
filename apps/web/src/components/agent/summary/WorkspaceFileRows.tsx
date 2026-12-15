import { useState } from 'react'

import { t } from '../../../i18n'
import { ArrowRight, ChevronDown, ChevronRight, File, Folder, Search, X } from '../../code/icons'
import { Button } from '../../ui/button'
import { IconButton } from '../../ui/icon-button'
import { Input } from '../../ui/input'

import { SummaryRow } from './ChatSummaryRows'

import type { RefObject } from 'react'

export type WorkspaceFileEntry = {
  path: string
  name: string
  kind: 'file' | 'directory'
  line?: number
  column?: number
  snippet?: string
}

type Props = {
  entries: WorkspaceFileEntry[]
  query?: string
  choose: (
    path: string,
    kind: WorkspaceFileEntry['kind'],
    line?: number,
    column?: number,
    keep?: boolean,
  ) => void
  focusSearch: () => void
}

export function WorkspaceFileRows({ entries, query, choose, focusSearch }: Props) {
  if (query)
    return (
      <SearchHits
        key={query}
        entries={entries}
        query={query}
        choose={choose}
        focusSearch={focusSearch}
      />
    )

  return (
    <>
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
    </>
  )
}

function SearchHits({ entries, query, choose, focusSearch }: Props & { query: string }) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const files = new Map<string, WorkspaceFileEntry[]>()

  for (const entry of entries) {
    const list = files.get(entry.path)

    if (list) list.push(entry)
    else files.set(entry.path, [entry])
  }

  return (
    <div
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || !(event.target instanceof HTMLButtonElement)) return
        const up = event.key === 'ArrowUp'

        if (!up && event.key !== 'ArrowDown') return
        event.preventDefault()
        const rows = [...event.currentTarget.querySelectorAll('button')]
        const index = rows.indexOf(event.target) + (up ? -1 : 1)

        if (index < 0) focusSearch()
        else rows[index]?.focus()
      }}
    >
      {[...files].map(([path, hits]) => {
        const collapsed = closed.has(path)
        const name = path.split('/').at(-1) ?? path

        return (
          <section key={path} className="pb-1">
            <Button
              variant="plain"
              className="sticky top-0 flex h-8 w-full items-center gap-1.5 rounded-md bg-surface px-2 text-left hover:bg-surface-sunken"
              title={path}
              aria-expanded={!collapsed}
              onClick={() => {
                const next = new Set(closed)

                if (collapsed) next.delete(path)
                else next.add(path)
                setClosed(next)
              }}
            >
              {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              <File size={14} className="shrink-0" />
              <span className="max-w-[60%] shrink-0 truncate font-medium text-main">{name}</span>
              <span className="min-w-0 flex-1 truncate text-tertiary">
                {path.slice(0, -name.length)}
              </span>
              <span className="tabular-nums text-tertiary">{hits.length}</span>
            </Button>
            {!collapsed &&
              hits.map((entry) => {
                const snippet = entry.snippet?.trim() ?? ''
                const start = snippet.toLowerCase().indexOf(query.toLowerCase())

                return (
                  <Button
                    key={`${String(entry.line)}:${String(entry.column)}`}
                    variant="plain"
                    data-search-hit
                    type="button"
                    title={snippet}
                    className="flex h-7 w-full min-w-0 items-center gap-2 rounded-md pr-2 pl-3 text-left font-mono text-xs hover:bg-state-hover"
                    onClick={(event) =>
                      choose(
                        entry.path,
                        entry.kind,
                        entry.line,
                        entry.column,
                        event.detail > 1 || event.shiftKey || event.detail === 0,
                      )
                    }
                  >
                    <span className="w-9 shrink-0 text-right tabular-nums text-tertiary">
                      {entry.line}
                    </span>
                    <span className="min-w-0 truncate">
                      {start < 0 ? (
                        snippet
                      ) : (
                        <>
                          {snippet.slice(0, start)}
                          <mark className="rounded-sm bg-status-warning/20 text-main">
                            {snippet.slice(start, start + query.length)}
                          </mark>
                          {snippet.slice(start + query.length)}
                        </>
                      )}
                    </span>
                  </Button>
                )
              })}
          </section>
        )
      })}
    </div>
  )
}

export function WorkspaceFileSearch({
  inputRef,
  listRef,
  contentSearch,
  keyboardNavigation,
  search,
  searchDraft,
  setSearch,
  setSearchDraft,
  busy,
  refetch,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  listRef: RefObject<HTMLDivElement | null>
  contentSearch: boolean
  keyboardNavigation: boolean
  search: string
  searchDraft: string
  setSearch: (value: string) => void
  setSearchDraft: (value: string) => void
  busy: boolean
  refetch: () => void
}) {
  return (
    <form
      className={contentSearch ? 'code-panel-toolbar' : 'flex gap-1'}
      onSubmit={(event) => {
        event.preventDefault()
        if (contentSearch && search && search === searchDraft.trim()) refetch()
        setSearch(searchDraft.trim())
      }}
    >
      {contentSearch && <Search className="ml-1 shrink-0 text-tertiary" size={15} />}
      <Input
        ref={inputRef}
        onKeyDown={(event) => {
          if (!keyboardNavigation || event.nativeEvent.isComposing) return
          if (event.key === 'Escape' && searchDraft) {
            event.stopPropagation()
            setSearch('')
            setSearchDraft('')

            return
          }
          if (searchDraft.trim() !== search) return
          const first = listRef.current?.querySelector(
            contentSearch ? '[data-search-hit]' : 'button',
          )

          if (first && event.key === 'ArrowDown') {
            event.preventDefault()
            if (first instanceof HTMLElement) first.focus()
          }
        }}
        data-code-search={keyboardNavigation ? '' : undefined}
        aria-label={contentSearch ? t('Search project content') : t('Find workspace files')}
        maxLength={200}
        className={contentSearch ? 'code-search-field flex-1' : 'flex-1'}
        value={searchDraft}
        onChange={(event) => setSearchDraft(event.target.value)}
        placeholder={contentSearch ? t('Search project content') : t('Find files')}
      />
      {contentSearch ? (
        <>
          {(searchDraft || search) && (
            <IconButton
              label={t('Clear search')}
              icon={<X />}
              size="sm"
              type="button"
              onClick={() => {
                setSearch('')
                setSearchDraft('')
                inputRef.current?.focus()
              }}
            />
          )}
          <IconButton
            label={t('Search')}
            icon={<ArrowRight />}
            disabled={!searchDraft.trim() || busy}
            size="sm"
            type="submit"
          />
        </>
      ) : (
        <IconButton label={t('Search')} icon={<Search />} type="submit" size="lg" />
      )}
    </form>
  )
}
