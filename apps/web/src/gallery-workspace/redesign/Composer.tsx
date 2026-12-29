import { ArrowUp, Check, CornerDownLeft } from 'lucide-react'
import { useState } from 'react'

import { primary } from './shared'

export function Composer({
  reply = false,
  onAnswer,
}: {
  reply?: boolean
  onAnswer?: (answer: string) => void
}) {
  const [draft, write] = useState('')
  const [saved, save] = useState('')

  function submit() {
    if (!draft.trim()) return
    if (onAnswer) onAnswer(draft.trim())
    else save(draft.trim())
    write('')
  }

  return (
    <div className="space-y-3">
      <form
        className="rounded-2xl border border-line-control bg-surface-sheet p-3 shadow-sm focus-within:border-line-active"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <textarea
          aria-label={reply ? 'Jawaban' : 'Tugas baru'}
          placeholder={reply ? 'Tulis jawabanmu…' : 'Apa yang ingin kamu kerjakan?'}
          rows={2}
          className="w-full resize-none bg-transparent px-1.5 py-1 text-[15px] outline-none placeholder:text-tertiary"
          value={draft}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 pl-1 text-xs text-tertiary">
            <CornerDownLeft size={13} />
            Simulasi
          </span>
          <button disabled={!draft.trim()} className={primary} type="submit">
            {reply ? 'Jawab' : 'Mulai tugas'}
            <ArrowUp size={15} />
          </button>
        </div>
      </form>
      {saved && (
        <p role="status" className="flex items-center gap-2 break-all text-[13px] text-secondary">
          <Check className="shrink-0 text-status-success" size={15} />
          Simulasi tugas · {saved}
        </p>
      )}
    </div>
  )
}
