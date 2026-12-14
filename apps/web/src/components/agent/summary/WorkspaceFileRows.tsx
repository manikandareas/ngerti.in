import { File, Folder } from '../../code/icons'
import { Button } from '../../ui/button'

import { SummaryRow } from './ChatSummaryRows'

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
  inPanel: boolean
  choose: (
    path: string,
    kind: WorkspaceFileEntry['kind'],
    line?: number,
    column?: number,
    keep?: boolean,
  ) => void
  focusSearch: () => void
}

export function WorkspaceFileRows({ entries, inPanel, choose, focusSearch }: Props) {
  return entries.map((entry) =>
    inPanel ? (
      <Button
        variant="plain"
        key={JSON.stringify([entry.path, entry.line])}
        type="button"
        title={entry.path}
        className="flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-2 text-left text-[13px] text-secondary hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
        onClick={(event) =>
          choose(
            entry.path,
            entry.kind,
            entry.line,
            entry.column,
            event.detail > 1 || event.shiftKey,
          )
        }
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            const up = event.key === 'ArrowUp'
            const row = event.currentTarget
            const next = up ? row.previousElementSibling : row.nextElementSibling

            if (next instanceof HTMLButtonElement) next.focus()
            else if (up) focusSearch()

            return
          }
          if (event.key === 'Enter' && entry.kind === 'file') {
            event.preventDefault()
            choose(entry.path, entry.kind, entry.line, entry.column, true)
          }
        }}
      >
        {entry.kind === 'directory' ? (
          <Folder className="mt-0.5 size-4 shrink-0" />
        ) : (
          <File className="mt-0.5 size-4 shrink-0" />
        )}
        <span className="min-w-0">
          <span className="block truncate">
            {entry.name}
            {entry.line ? `:${String(entry.line)}` : ''}
          </span>
          {entry.snippet && (
            <code className="block truncate text-xs text-tertiary">{entry.snippet}</code>
          )}
        </span>
      </Button>
    ) : (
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
    ),
  )
}
