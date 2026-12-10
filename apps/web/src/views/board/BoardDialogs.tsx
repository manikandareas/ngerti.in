import { Dialog } from '@base-ui/react/dialog'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import type { BoardCardItem, BoardColumnItem } from './types'
import type { ReactNode } from 'react'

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
  if (!column) return null

  return (
    <DeleteColumnDialogBody
      key={column.id}
      column={column}
      otherColumns={otherColumns}
      busy={busy}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  )
}

function DeleteColumnDialogBody({
  column,
  otherColumns,
  busy,
  onClose,
  onConfirm,
}: {
  column: BoardColumnItem
  otherColumns: BoardColumnItem[]
  busy: boolean
  onClose: () => void
  onConfirm: (targetColumnId: string) => void
}) {
  const [targetId, setTargetId] = useState(otherColumns[0]?.id ?? '')
  const resolvedTarget = otherColumns.some((c) => c.id === targetId)
    ? targetId
    : (otherColumns[0]?.id ?? '')

  return (
    <DialogShell
      open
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
  onSubmit: (information: string, done: () => void) => void
}) {
  if (!card) return null

  return (
    <ResumeCardDialogBody
      key={card.id}
      card={card}
      busy={busy}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  )
}

function ResumeCardDialogBody({
  card,
  busy,
  onClose,
  onSubmit,
}: {
  card: BoardCardItem
  busy: boolean
  onClose: () => void
  onSubmit: (information: string, done: () => void) => void
}) {
  const [info, setInfo] = useState('')

  return (
    <DialogShell open title={t('Resume {key}', { key: card.key })} busy={busy} onClose={onClose}>
      {card.blocker && <p className="text-[12.5px] text-secondary">{card.blocker}</p>}
      <form
        className="mt-3 space-y-3 text-[12.5px]"
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(info.trim(), () => setInfo(''))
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
            className="w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-primary outline-none focus:border-line-active"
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
