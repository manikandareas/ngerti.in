// Redesign: the sidebar's Files tab. It reads the Bot's workspace through the production hook
// (useRuntimeFiles); only how its folders are laid out is new. FilePreview.tsx opens a file.
import { clsx } from 'clsx'
import { Folder, RefreshCw, Search, Server } from 'lucide-react'
import { Fragment, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Tooltip } from '../../components/ui/tooltip'
import { useRuntimeFiles } from '../../hooks/useRuntimeFiles'
import { RuntimeFilesError } from '../../views/RuntimeFilesError'

import { folderLabel, kindOf } from './fileKinds'
import { FilePreview } from './FilePreview'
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
  onOpenConversation,
}: {
  teamId: string
  sessionId?: string | null
  filePath?: string
  messageId?: string
  isActive?: boolean
  refreshKey?: number
  onOpenConversation: (sessionId: string) => void
}) {
  const [query, setQuery] = useState('')
  const files = useRuntimeFiles(teamId, sessionId, isActive, refreshKey, filePath, messageId)
  const folders = files.path.split('/').filter(Boolean)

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

  const needle = query.trim().toLowerCase()
  const entries = (files.directory?.entries ?? [])
    .filter((entry) => entry.name.toLowerCase().includes(needle))
    .sort(
      (a, b) =>
        Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
        a.name.localeCompare(b.name),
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
              <span className="ssr-icon size-8 animate-pulse rounded-[10px]" />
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
                icon={folder ? <Folder /> : <Icon />}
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-4 pt-3">
        <nav aria-label="Folder" className="flex min-w-0 flex-1 items-center text-[12.5px]">
          {folders.map((name, index) => {
            const here = index === folders.length - 1

            return (
              <Fragment key={folders.slice(0, index + 1).join('/')}>
                {index > 0 && <span className="px-0.5 text-tertiary">/</span>}
                <button
                  type="button"
                  aria-current={here ? 'location' : undefined}
                  disabled={here}
                  onClick={() => go(`/${folders.slice(0, index + 1).join('/')}`)}
                  className={clsx(
                    'truncate rounded-md px-1.5 py-0.5',
                    here
                      ? 'font-medium text-main'
                      : 'text-tertiary hover:bg-state-hover hover:text-main',
                  )}
                >
                  {index === 0 ? 'Workspace' : name}
                </button>
              </Fragment>
            )
          })}
        </nav>
        {files.source && (
          <span
            title={files.source.label}
            className="flex min-w-0 items-center gap-1 text-[11.5px] text-tertiary"
          >
            <Server className="size-3 shrink-0" />
            <span className="truncate">{files.source.label}</span>
          </span>
        )}
        <Tooltip side="bottom" content="Refresh">
          <button type="button" aria-label="Refresh" onClick={files.refresh} className={iconButton}>
            <RefreshCw className={clsx('size-3.5', files.loading && 'animate-spin')} />
          </button>
        </Tooltip>
      </div>
      <div className="px-4 pt-2 pb-3">
        <label className="flex h-9 items-center gap-2 rounded-xl bg-[rgba(var(--color-text-base),0.05)] px-3 text-[13px] focus-within:ring-1 focus-within:ring-line-active">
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
