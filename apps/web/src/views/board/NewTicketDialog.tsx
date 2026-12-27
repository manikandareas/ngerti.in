import { Dialog } from '@base-ui/react/dialog'
import clsx from 'clsx'
import { ChevronRight, FolderGit2, Lock, UserRound, Users, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { comboText } from '../../lib/platform'

import { BotFace, CategoryIcon, PriorityBars } from './icons'
import { botOptions, priorityOptions, projectOptions, statusOptions } from './options'
import { ChipPicker } from './PropertyMenu'
import { autoSizeTextarea, PRIORITY_OPTIONS } from './types'

import type { KeyboardEvent } from 'react'

import type {
  BoardBotOption,
  BoardColumnItem,
  BoardProjectOption,
  BoardSummary,
  TicketPriority,
} from './types'

const ICON = 'h-3.5 w-3.5'
const BARE_INPUT =
  'w-full min-w-0 bg-transparent text-primary outline-none focus-visible:shadow-none placeholder:text-tertiary disabled:opacity-60'

export type NewTicketPayload = {
  column_id: string
  title: string
  instruction: string
  priority: TicketPriority
  assignee_agent_id: string | null
  project_id: string | null
}

/** Compose a ticket: title, instructions, and its properties as chips. */
export function NewTicketDialog({
  board,
  columns,
  columnId,
  bots,
  projects,
  busy,
  onClose,
  onSubmit,
}: {
  board: BoardSummary
  columns: BoardColumnItem[]
  columnId: string
  bots: BoardBotOption[]
  projects: BoardProjectOption[]
  busy: boolean
  onClose: () => void
  /** `created` runs once the ticket exists. */
  onSubmit: (payload: NewTicketPayload, created: () => void) => void
}) {
  const [title, setTitle] = useState('')
  const [instruction, setInstruction] = useState('')
  const [status, setStatus] = useState(columnId)
  const [priority, setPriority] = useState<TicketPriority>('none')
  const [assignee, setAssignee] = useState('')
  const [projectId, setProjectId] = useState(board.default_project_id ?? '')
  const [more, setMore] = useState(false)
  const refocusPending = useRef(false)
  const titleRef = useRef<HTMLInputElement>(null)
  const instructionRef = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    autoSizeTextarea(instructionRef.current)
  }, [instruction])

  useEffect(() => {
    if (!busy && refocusPending.current) {
      refocusPending.current = false
      titleRef.current?.focus()
    }
  }, [busy])

  const column = columns.find((c) => c.id === status)
  const bot = bots.find((b) => b.id === assignee)
  const project = projects.find((p) => p.id === projectId)

  function handleSubmitShortcut(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing)
      return
    event.preventDefault()
    if (!event.repeat) submit()
  }

  function submit() {
    const clean = title.trim()

    if (!clean || busy) return
    onSubmit(
      {
        column_id: status,
        title: clean,
        instruction: instruction.trim(),
        priority,
        assignee_agent_id: assignee || null,
        project_id: projectId || null,
      },
      () => {
        if (!more) return onClose()
        setTitle('')
        setInstruction('')
        refocusPending.current = true
      },
    )
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/50" />
        <Dialog.Popup
          initialFocus={titleRef}
          className="fixed left-1/2 top-[min(16vh,88px)] z-[1001] flex max-h-[calc(100vh-4rem)] w-[680px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-line-control bg-surface-raised text-primary shadow-2xl outline-none"
        >
          <form
            className="flex min-h-0 flex-1 flex-col overflow-y-auto"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <header className="flex items-center justify-between gap-3 px-4 pt-3.5">
              <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
                <span className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full bg-surface-sunken px-2 text-secondary">
                  {board.visibility === 'private' ? (
                    <Lock className="h-3 w-3 shrink-0" />
                  ) : (
                    <Users className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">{board.name}</span>
                </span>
                <ChevronRight className={clsx(ICON, 'shrink-0 text-tertiary')} />
                <Dialog.Title className="truncate font-medium text-primary">
                  {t('New ticket')}
                </Dialog.Title>
              </div>
              <Dialog.Close
                disabled={busy}
                aria-label={t('Close')}
                className="rounded-md p-1 text-tertiary transition-colors hover:bg-state-hover hover:text-primary disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </Dialog.Close>
            </header>

            <div className="px-5 pb-3 pt-4">
              <input
                ref={titleRef}
                value={title}
                maxLength={120}
                disabled={busy}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={handleSubmitShortcut}
                placeholder={t('Ticket title')}
                aria-label={t('Ticket title')}
                className={clsx(BARE_INPUT, 'text-[18px] font-semibold tracking-tight')}
              />
              <textarea
                ref={instructionRef}
                value={instruction}
                maxLength={12_000}
                disabled={busy}
                rows={3}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={handleSubmitShortcut}
                placeholder={t('Add instructions for the Bot…')}
                aria-label={t('Instructions')}
                className={clsx(
                  BARE_INPUT,
                  'mt-2 max-h-[40vh] min-h-[72px] resize-none overflow-y-auto text-[13.5px] leading-relaxed',
                )}
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 px-4 pb-4">
              <ChipPicker
                label={t('Status')}
                value={status}
                options={statusOptions(columns)}
                disabled={busy}
                onSelect={setStatus}
              >
                {column && <CategoryIcon category={column.category} />}
                <span className="truncate">{column?.name}</span>
              </ChipPicker>
              <ChipPicker
                label={t('Priority')}
                value={priority}
                options={priorityOptions()}
                disabled={busy}
                onSelect={(value) => setPriority(value as TicketPriority)}
              >
                <PriorityBars priority={priority} />
                <span className="truncate">
                  {priority === 'none'
                    ? t('Priority')
                    : t(PRIORITY_OPTIONS.find((p) => p.value === priority)?.label ?? '')}
                </span>
              </ChipPicker>
              <ChipPicker
                label={t('Assignee')}
                value={assignee}
                options={botOptions(bots, t('Unassigned'))}
                disabled={busy}
                onSelect={setAssignee}
              >
                {bot ? (
                  <BotFace id={bot.id} name={bot.name} bots={bots} size="xs" />
                ) : (
                  <UserRound className={clsx(ICON, 'shrink-0')} />
                )}
                <span className="truncate">{bot?.name ?? t('Assignee')}</span>
              </ChipPicker>
              <ChipPicker
                label={t('Project')}
                value={projectId}
                options={projectOptions(projects)}
                disabled={busy}
                onSelect={setProjectId}
              >
                <FolderGit2 className={clsx(ICON, 'shrink-0')} />
                <span className="truncate">{project?.name ?? t('Project')}</span>
              </ChipPicker>
            </div>

            <footer className="flex items-center justify-end gap-3 border-t border-line-control/60 px-4 py-3">
              <span className="mr-auto hidden text-[11.5px] text-tertiary sm:inline">
                {t('{combo} to create', { combo: comboText('mod+enter') })}
              </span>
              <span className="inline-flex items-center gap-2 text-[12.5px] text-secondary">
                <Switch
                  checked={more}
                  disabled={busy}
                  label={t('Create more')}
                  onChange={setMore}
                />
                <span aria-hidden="true">{t('Create more')}</span>
              </span>
              <Button size="sm" variant="primary" type="submit" disabled={busy || !title.trim()}>
                {t('Create ticket')}
              </Button>
            </footer>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
