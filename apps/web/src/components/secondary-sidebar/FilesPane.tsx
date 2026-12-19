// Redesign: the sidebar's Files tab. It reads the Bot's workspace through the production hook
// (useRuntimeFiles); only how its folders are laid out is new. FilePreview.tsx opens a file.
import { clsx } from 'clsx'
import { Folder, RefreshCw, Search, Server } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Tooltip } from '../../components/ui/tooltip'
import { useRuntimeFiles } from '../../hooks/useRuntimeFiles'
import { RuntimeFilesError } from '../../views/RuntimeFilesError'

import { folderLabel, kindOf } from './fileKinds'
import { FilePreview } from './FilePreview'
import { PixelIcon } from './PixelIcon'
import { Chevron, Empty, Row, Section } from './rows'

const iconButton =
  'flex size-7 shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main'

/** A Bot's or Task's workspace: a folder's rows, then a file's preview in their place. */
export function FilesPane({
  teamId,
  sessionId,
  filePath,
  messageId,
  isActive = true,
  refreshKey = 0,
  initialConversation,
  onOpenConversation,
}: {
  teamId: string
  sessionId?: string | null
  filePath?: string
  messageId?: string
  isActive?: boolean
  refreshKey?: number
  initialConversation?: {
    runtimeId?: string | null
    runtimeLabel?: string | null
    title?: string | null
  } | null
  onOpenConversation: (sessionId: string) => void
}) {
  const [query, setQuery] = useState('')
  const files = useRuntimeFiles(
    teamId,
    sessionId,
    isActive,
    refreshKey,
    filePath,
    messageId,
    initialConversation,
  )
  const folders = files.path.split('/').filter(Boolean)
  const needle = query.trim().toLowerCase()
  const rawEntries = files.directory?.entries
  const entries = useMemo(
    () =>
      (rawEntries ?? [])
        .filter((entry) => entry.name.toLowerCase().includes(needle))
        .sort(
          (a, b) =>
            Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
            a.name.localeCompare(b.name),
        ),
    [rawEntries, needle],
  )

  if (!sessionId)
    return (
      <Empty
        icon={<Server />}
        title="No runtime selected"
        note="Choose a runtime to browse its workspace."
      />
    )
  if (files.error && !files.tooLarge)
    return (
      <RuntimeFilesError
        error={files.error}
        errorCode={files.errorCode}
        filePath={`${files.path}/${files.fileName}`}
        source={files.source}
        onRetry={files.refresh}
        onOpenConversation={onOpenConversation}
      />
    )
  if (!files.source && !files.loading)
    return (
      <Empty
        icon={<Server />}
        title="No runtime selected"
        note="Choose a runtime to browse its workspace."
      />
    )
  if (files.fileName)
    return (
      <FilePreview
        key={`${files.path}/${files.fileName}`}
        files={files}
        folders={folders}
        teamId={teamId}
      />
    )

  const go = (path: string) => {
    setQuery('')
    files.navigate(path)
  }

  function body() {
    if (files.error)
      return (
        <Empty icon={<Folder />} title="Could not open this folder" note={files.error}>
          <Button size="sm" variant="secondary" onClick={files.refresh}>
            Try again
          </Button>
        </Empty>
      )
    if (!files.directory)
      return (
        <div className="ssr-group" aria-busy>
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-3 px-2.5 py-2">
              <span className="ssr-icon px-corners size-8 animate-pulse" />
              <span className="h-3 w-1/2 animate-pulse rounded-full bg-state-selected" />
            </div>
          ))}
        </div>
      )
    if (!entries.length)
      return (
        <Empty
          icon={needle ? <Search /> : <Folder />}
          title={needle ? 'Nothing matches' : 'This folder is empty'}
          note={needle ? `No file here is named like “${query.trim()}”.` : undefined}
        />
      )

    return (
      <Section id="files" title={folderLabel(folders, folders.length - 1)} count={entries.length}>
        <ul>
          {entries.map((entry) => {
            const folder = entry.kind === 'directory'
            const { Icon, label } = kindOf(entry.name)

            return (
              <Row
                key={entry.name}
                icon={folder ? <span className="files-folder"><PixelIcon name="Files" /></span> : <Icon />}
                title={entry.name}
                note={folder ? 'Folder' : label}
                onClick={() =>
                  folder ? go(`${files.path}/${entry.name}`) : files.openFile(entry.name)
                }
                end={<Chevron open={false} />}
              />
            )
          })}
        </ul>
      </Section>
    )
  }

  const here = folders.length > 1 ? folders[folders.length - 1] : 'Workspace'

  return (
    <div className="files-pane flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 px-3 pt-3 pb-3">
        <div className="files-card px-corners flex min-w-0 items-center gap-3 p-2.5">
          <span className="files-card-icon px-corners flex size-10 shrink-0 items-center justify-center">
            <PixelIcon name="Files" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-main" title={files.path}>
              {here}
            </span>
            {files.source && (
              <span
                title={files.source.label}
                className="mt-0.5 flex min-w-0 items-center gap-1 text-[11.5px] text-tertiary"
              >
                <Server className="size-3 shrink-0" />
                <span className="truncate">{files.source.label}</span>
              </span>
            )}
          </span>
          <Tooltip side="bottom" content="Refresh">
            <button type="button" aria-label="Refresh" onClick={files.refresh} className={iconButton}>
              <RefreshCw className={clsx('size-3.5', files.loading && 'animate-spin')} />
            </button>
          </Tooltip>
        </div>
        {folders.length > 1 && (
          <nav aria-label="Folder" className="flex min-w-0 flex-wrap items-center gap-1 text-[12px]">
            {folders.map((name, index) => {
              const current = index === folders.length - 1

              return (
                <Fragment key={folders.slice(0, index + 1).join('/')}>
                  {index > 0 && <span className="text-tertiary">/</span>}
                  <button
                    type="button"
                    aria-current={current ? 'location' : undefined}
                    disabled={current}
                    onClick={() => go(`/${folders.slice(0, index + 1).join('/')}`)}
                    className={clsx(
                      'files-crumb px-corners max-w-[9rem] truncate px-2 py-1',
                      current ? 'font-medium text-main' : 'text-secondary hover:text-main',
                    )}
                  >
                    {index === 0 ? 'Workspace' : name}
                  </button>
                </Fragment>
              )
            })}
          </nav>
        )}
        <label className="files-search px-corners flex h-9 items-center gap-2 px-3 text-[13px]">
          <Search className="size-3.5 shrink-0 text-tertiary" />
          <input
            aria-label="Filter files"
            placeholder="Filter this folder"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.stopPropagation()
                setQuery('')
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-main outline-none placeholder:text-tertiary"
          />
        </label>
      </div>
      <div className="ssr-stack flex min-h-0 flex-1 flex-col overflow-y-auto pb-6">
        {body()}
        {files.directory?.truncated && (
          <p className="px-3 text-xs text-tertiary">First 500 items</p>
        )}
      </div>
    </div>
  )
}
