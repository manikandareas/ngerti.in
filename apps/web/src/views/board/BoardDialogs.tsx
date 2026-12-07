import { Dialog } from '@base-ui/react/dialog'
import { Lock, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import type {
  BoardCardItem,
  BoardColumnItem,
  BoardProjectOption,
  BoardSummary,
  BoardVisibility,
} from './types'
import type { FormEvent, ReactNode } from 'react'

type BoardTemplate = 'standard' | 'simple' | 'empty'

function DialogShell({
  open,
  title,
  busy,
  onClose,
  children,
}: {
  open: boolean
  title: string
  busy?: boolean
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[1000] bg-black/50" />
        <Dialog.Popup className="fixed left-1/2 top-1/2 z-[1001] max-h-[calc(100vh-32px)] w-[440px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-line-control bg-surface-raised p-5 text-primary shadow-2xl">
          <Dialog.Title className="mb-3 text-[15px] font-semibold text-primary">
            {title}
          </Dialog.Title>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function CreateBoardDialog({
  open,
  busy,
  projects,
  onClose,
  onSubmit,
}: {
  open: boolean
  busy: boolean
  projects: BoardProjectOption[]
  onClose: () => void
  onSubmit: (payload: {
    name: string
    visibility: BoardVisibility
    key_prefix?: string
    default_project_id: string | null
    template: BoardTemplate
  }) => void
}) {
  const [name, setName] = useState('')
  const [visibility, setVisibility] = useState<BoardVisibility>('team')
  const [template, setTemplate] = useState<BoardTemplate>('standard')
  const [defaultProjectId, setDefaultProjectId] = useState('')

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()

    if (!trimmed) return
    onSubmit({
      name: trimmed,
      visibility,
      default_project_id: defaultProjectId || null,
      template,
    })
    setName('')
    setVisibility('team')
    setTemplate('standard')
    setDefaultProjectId('')
  }

  return (
    <DialogShell open={open} title={t('New board')} busy={busy} onClose={onClose}>
      <form className="space-y-3 text-[12.5px]" onSubmit={handleSubmit}>
        <label className="block space-y-1">
          <span className="text-secondary">{t('Board name')}</span>
          <input
            autoFocus
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            placeholder={t('e.g. Engineering, Personal Backlog')}
            className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-focus"
          />
        </label>

        <div className="space-y-1">
          <span className="text-secondary">{t('Visibility')}</span>
          <div className="grid grid-cols-2 gap-2">
            {(['team', 'private'] as const).map((vis) => (
              <button
                key={vis}
                type="button"
                disabled={busy}
                onClick={() => setVisibility(vis)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                  visibility === vis
                    ? 'border-line-focus bg-state-selected text-primary'
                    : 'border-line-control bg-surface-sheet text-secondary hover:bg-state-hover'
                }`}
              >
                {vis === 'team' ? (
                  <Users className="h-4 w-4 text-link" />
                ) : (
                  <Lock className="h-4 w-4 text-status-warning" />
                )}
                <div>
                  <div className="font-medium capitalize text-primary">{vis}</div>
                  <div className="text-[10.5px] text-tertiary">
                    {vis === 'team' ? t('Shared with Team') : t('Only visible to you')}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-secondary">{t('Column template')}</span>
          <AppSelect
            value={template}
            disabled={busy}
            onValueChange={(value) => setTemplate(value as BoardTemplate)}
            triggerClassName="w-full"
            positionerClassName="z-[1002]"
            options={[
              { value: 'standard', label: t('Standard (Todo, In Progress, In Review, Done)') },
              { value: 'simple', label: t('Simple (Todo, In Progress, Done)') },
              { value: 'empty', label: t('Minimal (Todo)') },
            ]}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-secondary">{t('Default Project (optional)')}</span>
          <AppSelect
            value={defaultProjectId}
            disabled={busy}
            onValueChange={setDefaultProjectId}
            triggerClassName="w-full"
            positionerClassName="z-[1002]"
            options={[
              { value: '', label: t('None (multi-project)') },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={busy || !name.trim()}>
            {t('Create board')}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export function BoardSettingsDialog({
  board,
  busy,
  projects,
  onClose,
  onSubmit,
}: {
  board: BoardSummary | null
  busy: boolean
  projects: BoardProjectOption[]
  onClose: () => void
  onSubmit: (payload: {
    expected_revision: number
    name: string
    key_prefix: string
    default_project_id: string | null
  }) => void
}) {
  const [name, setName] = useState(board?.name ?? '')
  const [prefix, setPrefix] = useState(board?.key_prefix ?? '')
  const [projectId, setProjectId] = useState(board?.default_project_id ?? '')

  if (!board) return null

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!board) return
    const cleanName = name.trim()
    const cleanPrefix = prefix
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')

    if (!cleanName || cleanPrefix.length < 2) return
    onSubmit({
      expected_revision: board.revision,
      name: cleanName,
      key_prefix: cleanPrefix,
      default_project_id: projectId || null,
    })
  }

  return (
    <DialogShell open={Boolean(board)} title={t('Board settings')} busy={busy} onClose={onClose}>
      <form className="space-y-3 text-[12.5px]" onSubmit={handleSubmit}>
        <label className="block space-y-1">
          <span className="text-secondary">{t('Board name')}</span>
          <input
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-focus"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-secondary">{t('Ticket key prefix')}</span>
          <input
            required
            minLength={2}
            maxLength={8}
            value={prefix}
            onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            disabled={busy}
            className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 font-mono text-primary outline-none focus:border-line-focus"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-secondary">{t('Default Project')}</span>
          <AppSelect
            value={projectId}
            disabled={busy}
            onValueChange={setProjectId}
            triggerClassName="w-full"
            positionerClassName="z-[1002]"
            options={[
              { value: '', label: t('None (multi-project)') },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={busy}>
            {t('Save changes')}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export function DeleteColumnDialog({
  column,
  otherColumns,
  busy,
  onClose,
  onConfirm,
}: {
  column: BoardColumnItem | null
  otherColumns: BoardColumnItem[]
  busy: boolean
  onClose: () => void
  onConfirm: (targetColumnId: string) => void
}) {
  const [targetId, setTargetId] = useState(otherColumns[0]?.id ?? '')

  if (!column) return null
  const resolvedTarget = otherColumns.some((c) => c.id === targetId)
    ? targetId
    : (otherColumns[0]?.id ?? '')

  return (
    <DialogShell
      open={Boolean(column)}
      title={t('Delete "{name}"?', { name: column.name })}
      busy={busy}
      onClose={onClose}
    >
      <p className="text-[12.5px] text-secondary">
        {t('Choose where to move existing tickets from this column:')}
      </p>
      <AppSelect
        value={resolvedTarget}
        disabled={busy}
        onValueChange={setTargetId}
        className="mt-3"
        triggerClassName="w-full"
        ariaLabel={t('Destination column')}
        positionerClassName="z-[1002]"
        options={otherColumns.map((col) => ({
          value: col.id,
          label: t('Move tickets to {name}', { name: col.name }),
        }))}
      />
      <div className="mt-5 flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy || !resolvedTarget}
          onClick={() => onConfirm(resolvedTarget)}
        >
          {t('Move & delete')}
        </Button>
      </div>
    </DialogShell>
  )
}

export function ResumeCardDialog({
  card,
  busy,
  onClose,
  onSubmit,
}: {
  card: BoardCardItem | null
  busy: boolean
  onClose: () => void
  onSubmit: (information: string) => void
}) {
  const [info, setInfo] = useState('')

  if (!card) return null

  return (
    <DialogShell
      open={Boolean(card)}
      title={t('Resume {key}', { key: card.key })}
      busy={busy}
      onClose={onClose}
    >
      {card.blocker && <p className="text-[12.5px] text-secondary">{card.blocker}</p>}
      <form
        className="mt-3 space-y-3 text-[12.5px]"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(info.trim())
          setInfo('')
        }}
      >
        <label className="block space-y-1">
          <span className="text-secondary">{t('Additional information (optional)')}</span>
          <textarea
            autoFocus
            rows={3}
            maxLength={8000}
            value={info}
            disabled={busy}
            onChange={(e) => setInfo(e.target.value)}
            className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-focus"
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" variant="primary" type="submit" disabled={busy}>
            {t('Resume card')}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}
