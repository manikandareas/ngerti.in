import clsx from 'clsx'
import { Download, FileText, Plus, X } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import { CategoryIcon } from './icons'

import type { BoardArtifactItem, BoardCardItem, BoardColumnItem } from './types'

const ICON = 'h-3.5 w-3.5'

export const HEADER_BUTTON =
  'flex h-7 w-7 items-center justify-center rounded-md text-secondary outline-none transition-colors hover:bg-state-hover hover:text-primary disabled:opacity-35 data-[popup-open]:bg-state-selected'

/** What needs the owner's attention, shown once under the title. */
export function AttentionNote({ card }: { card: BoardCardItem }) {
  let note: { warning: boolean; title: string; body: string } | null = null

  if (card.run_status === 'unknown' && card.blocker)
    note = { warning: false, title: t('Needs confirmation'), body: card.blocker }
  else if (card.blocker) note = { warning: false, title: t('Blocked'), body: card.blocker }
  else if (card.review_feedback && !card.is_done)
    note = { warning: true, title: t('Reviewer asked for changes'), body: card.review_feedback }
  if (!note) return null

  return (
    <div
      className={clsx(
        'mt-4 rounded-lg border-l-2 px-3.5 py-2.5',
        note.warning
          ? 'border-status-warning bg-status-warning/10'
          : 'border-status-attention bg-status-attention/10',
      )}
    >
      <div className="text-[12.5px] font-semibold text-primary">{note.title}</div>
      <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-relaxed text-secondary">
        {note.body}
      </p>
    </div>
  )
}

function categoryOf(columns: BoardColumnItem[], card: BoardCardItem) {
  return columns.find((c) => c.id === card.column_id)?.category ?? 'unstarted'
}

export function Prerequisites({
  card,
  boardCards,
  columns,
  busy,
  onChange,
  onOpen,
}: {
  card: BoardCardItem
  boardCards: BoardCardItem[]
  columns: BoardColumnItem[]
  busy: boolean
  onChange: (ids: string[]) => void
  onOpen: (cardId: string) => void
}) {
  const linked = card.dependency_ids
    .map((id) => boardCards.find((c) => c.id === id))
    .filter((c): c is BoardCardItem => Boolean(c))
  const available = boardCards.filter(
    (c) => c.id !== card.id && !card.dependency_ids.includes(c.id),
  )

  return (
    <section className="mt-6">
      {linked.length > 0 && (
        <>
          <h2 className="mb-1 text-[13px] font-medium text-tertiary">{t('Prerequisites')}</h2>
          <ul className="mb-1">
            {linked.map((dep) => (
              <li
                key={dep.id}
                className="group -mx-2 flex h-9 items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-state-hover"
              >
                <CategoryIcon category={categoryOf(columns, dep)} />
                <button
                  type="button"
                  onClick={() => onOpen(dep.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="font-mono text-[11.5px] text-tertiary">{dep.key}</span>
                  <span className="truncate text-primary">{dep.title}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onChange(card.dependency_ids.filter((id) => id !== dep.id))}
                  className="rounded p-1 text-tertiary opacity-0 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                  aria-label={t('Remove prerequisite')}
                  title={t('Remove prerequisite')}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {available.length > 0 && (
        <Menu>
          <MenuTrigger
            disabled={busy}
            className="-mx-2 inline-flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-secondary outline-none transition-colors hover:bg-state-hover hover:text-primary data-[popup-open]:bg-state-selected"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('Add prerequisite')}
          </MenuTrigger>
          <MenuContent className="w-72">
            {available.map((dep) => (
              <MenuItem
                key={dep.id}
                icon={<CategoryIcon category={categoryOf(columns, dep)} />}
                hint={<span className="font-mono normal-case tracking-normal">{dep.key}</span>}
                onClick={() => onChange([...card.dependency_ids, dep.id])}
              >
                <span className="block truncate">{dep.title}</span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
    </section>
  )
}

export function TicketResult({
  card,
  onDownload,
}: {
  card: BoardCardItem
  onDownload: (file: BoardArtifactItem) => void
}) {
  if (!card.submission?.summary && card.artifacts.length === 0) return null

  return (
    <section className="mt-8">
      <h2 className="mb-2 text-[13px] font-semibold text-primary">{t('Result')}</h2>
      {card.submission?.summary && (
        <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-secondary">
          {card.submission.summary}
        </p>
      )}
      {card.artifacts.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {card.artifacts.map((file) => (
            <button
              key={file.fileId}
              type="button"
              onClick={() => onDownload(file)}
              className="group inline-flex h-8 items-center gap-2 rounded-lg border border-line-control/70 bg-surface-raised px-2.5 text-[12.5px] text-primary transition-colors hover:border-line-control hover:bg-state-hover"
            >
              <FileText className={`${ICON} text-tertiary`} />
              <span className="font-mono text-[12px]">{file.name}</span>
              <Download className={`${ICON} text-tertiary group-hover:text-primary`} />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
