import { useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { t } from '../../i18n'

/** The ticket's markdown description: rendered, and a click on it (not on a link) edits the source. */
export function TicketDescription({
  value,
  disabled,
  onSave,
}: {
  value: string
  disabled: boolean
  onSave: (next: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)

  if (draft !== null)
    return (
      <textarea
        autoFocus
        value={draft}
        disabled={disabled}
        maxLength={12000}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== value) onSave(draft)
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            setDraft(null)
          }
        }}
        aria-label={t('Description')}
        placeholder={t('Add description… Markdown and ```mermaid diagrams are supported.')}
        className="[field-sizing:content] mt-4 min-h-[120px] w-full resize-none bg-transparent font-mono text-[13.5px] leading-relaxed text-primary outline-none focus-visible:shadow-none placeholder:font-sans placeholder:text-tertiary"
      />
    )

  if (!value.trim())
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setDraft('')}
        className="mt-4 block min-h-[72px] w-full text-left text-[14.5px] text-tertiary focus-visible:shadow-none"
      >
        {t('Add description…')}
      </button>
    )

  return (
    // A click that lands on a link, a code copy button or a diagram stays theirs.
    <div
      title={disabled ? undefined : t('Click to edit')}
      onClick={(e) => {
        if (disabled || window.getSelection()?.toString()) return
        if ((e.target as HTMLElement).closest('a, button, pre, [data-streamdown="mermaid-block"]'))
          return
        setDraft(value)
      }}
      className="-mx-2 mt-3 cursor-text rounded-lg px-2 py-1 transition-colors hover:bg-state-hover/50"
    >
      <MessageResponse diagrams className="selectable text-[14.5px] text-primary">
        {value}
      </MessageResponse>
    </div>
  )
}
