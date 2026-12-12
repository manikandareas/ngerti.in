import { useEffect, useRef } from 'react'

import { t } from '../../../i18n'
import { isMac } from '../../../lib/platform'
import { Button } from '../../ui/button'

import { ComposerVoiceButton } from './ComposerVoiceButton'
import { PixelIcon } from './DecisionIcon'
import { DictationBar } from './DictationBar'
import { useVoiceDictation } from './useVoiceDictation'
import { dictationInsert, isVoiceShortcut } from './voiceDictation'

import type { ReactNode } from 'react'

/**
 * A question answered in words: a field and "Send", opened by "Other…". Esc
 * closes it; the caller keeps `text`, so what was typed is there when it opens again.
 * With `voiceTeamId`, a microphone (or mod+shift+U) dictates: while it records, a
 * bar like the iOS composer's takes the field's place. ■ puts the transcript in
 * the field to be read and sent; ↑ sends it as soon as it is in.
 */
export function AnswerField({
  text,
  onText,
  onSend,
  onClose,
  label = t('Your answer'),
  action = t('Send'),
  optional = false,
  multiline = false,
  focusOnOpen = true,
  showSend = true,
  actions,
  maxLength,
  voiceTeamId,
}: {
  text: string
  onText: (text: string) => void
  onSend: (text: string) => void
  onClose: () => void
  /** The field's name, shown while it is empty. */
  label?: string
  /** What the button does. */
  action?: string
  /** It may be sent empty. */
  optional?: boolean
  multiline?: boolean
  focusOnOpen?: boolean
  showSend?: boolean
  actions?: ReactNode
  /** The most characters it takes, where the server takes no more. */
  maxLength?: number
  voiceTeamId?: string
}) {
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const voice = useVoiceDictation({
    teamId: voiceTeamId,
    meter: true,
    onText: (spoken, { send }) => {
      const next = text + dictationInsert(spoken, text)

      onText(next)
      if (send && next.trim()) onSend(next.trim())
    },
  })

  const idle = voice.phase.kind === 'idle'

  // On opening, and when a take ends: the field is back, with any transcript in it.
  useEffect(() => {
    if (idle && focusOnOpen) field.current?.focus()
  }, [idle, focusOnOpen])

  if (!idle)
    return (
      <DictationBar
        phase={voice.phase}
        elapsedMs={voice.elapsedMs}
        levels={voice.levels}
        onCancel={voice.cancel}
        onStop={() => voice.stop()}
        onSend={() => voice.stop({ send: true })}
      />
    )

  const Field = multiline ? 'textarea' : 'input'

  return (
    <form
      className="chat-ask-field flex flex-wrap items-center justify-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (optional || text.trim()) onSend(text.trim())
      }}
    >
      <Field
        ref={(node: HTMLTextAreaElement | HTMLInputElement | null) => {
          field.current = node
        }}
        rows={3}
        value={text}
        maxLength={maxLength}
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault()
            event.stopPropagation()
            if (optional || text.trim()) onSend(text.trim())

            return
          }
          if (voice.available && isVoiceShortcut(event.nativeEvent, isMac)) {
            event.preventDefault()
            voice.toggle()

            return
          }
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }}
        aria-label={label}
        placeholder={label}
        className="chat-ask-input min-w-0 flex-1 text-main placeholder:text-tertiary"
      />
      {actions && <div className="mr-auto flex flex-wrap items-center gap-1">{actions}</div>}
      {voice.available && <ComposerVoiceButton hero={false} onStart={() => void voice.start()} />}
      {showSend && (
        <Button
          type="submit"
          size="md"
          className="chat-ask-send"
          disabled={!optional && !text.trim()}
        >
          {action}
          <PixelIcon name="arrow" />
        </Button>
      )}
    </form>
  )
}
