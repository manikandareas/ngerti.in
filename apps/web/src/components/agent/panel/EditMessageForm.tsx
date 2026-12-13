import { useState } from 'react'

import { HistoryActions } from '../../code/CodeHistory'
import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { InputGroup, InputGroupInput } from '../../ui/input-group'

/** Inline editor for a sent message. Sending runs it in a new task, so this one stays as it was. */
export function EditMessageForm({
  text,
  history,
  onCancel,
  onSend,
}: {
  history?: { teamId: string; sessionId: string; messageId: string }
  text: string
  onCancel: () => void
  onSend: (text: string) => void
}) {
  const [draft, setDraft] = useState(text)
  const trimmed = draft.trim()
  const [rewind, setRewind] = useState(false)

  return (
    <InputGroup
      render={<form />}
      className="flex w-full flex-col gap-2 rounded-[18px] rounded-br-md user-message-bubble chat-bubble-mine p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!rewind && trimmed) onSend(trimmed)
      }}
    >
      <InputGroupInput
        render={<textarea />}
        autoFocus
        value={draft}
        aria-label={t('Edit message')}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') onCancel()
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            if (!rewind && trimmed) onSend(trimmed)
          }
        }}
        className="max-h-[40vh] min-h-[44px] w-full resize-none px-1.5 py-1 text-[13.5px] text-main [field-sizing:content]"
      />
      {history && rewind && <HistoryActions {...history} text={trimmed} onDone={onCancel} />}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {history && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!trimmed && !rewind}
            onClick={() => setRewind(!rewind)}
          >
            {rewind ? t('Fork instead') : t('Rewind…')}
          </Button>
        )}
        <span className="mr-auto pl-1.5 text-[11.5px] text-tertiary">
          {!rewind &&
            (history
              ? t('Portable fork · same checkout')
              : t('Runs in a new task. This one stays as it is.'))}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        {!rewind && (
          <Button type="submit" size="sm" disabled={!trimmed}>
            {t('Send in new task')}
          </Button>
        )}
      </div>
    </InputGroup>
  )
}
