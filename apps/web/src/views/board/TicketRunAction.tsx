import { Play, RotateCcw, Square } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { BoardCardItem } from './types'

const ICON = 'h-3.5 w-3.5'

/** The one run action that applies now, with the resume note box when blocked. */
export function RunAction({
  card,
  busy,
  onCommand,
}: {
  card: BoardCardItem
  busy: boolean
  onCommand: (command: 'start' | 'stop' | 'resume', information?: string) => void
}) {
  const [resumeInfo, setResumeInfo] = useState('')

  if (card.start_requested) {
    return (
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={busy || card.run_status === 'cancel_requested'}
        onClick={() => onCommand('stop')}
      >
        <Square className="h-3 w-3 fill-current" />
        {card.run_status === 'cancel_requested' ? t('Stopping…') : t('Stop')}
      </Button>
    )
  }
  if (card.run_status === 'blocked') {
    return (
      <div className="space-y-2">
        <textarea
          value={resumeInfo}
          onChange={(e) => setResumeInfo(e.target.value)}
          rows={2}
          maxLength={8000}
          placeholder={t('Add what the Bot needs (optional)')}
          className="w-full resize-none rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-[12.5px] text-primary outline-none placeholder:text-tertiary focus:border-line-focus"
        />
        <Button
          size="sm"
          variant="primary"
          className="w-full"
          disabled={busy}
          onClick={() => onCommand('resume', resumeInfo.trim())}
        >
          <RotateCcw className={ICON} />
          {t('Resume')}
        </Button>
      </div>
    )
  }
  if (card.is_done) return null

  return (
    <>
      <Button
        size="sm"
        variant="primary"
        className="w-full"
        disabled={busy || !card.assignee_agent_id}
        onClick={() => onCommand('start')}
      >
        <Play className="h-3 w-3 fill-current" />
        {card.run_status === 'unknown' ? t('Start again') : t('Start')}
      </Button>
      {!card.assignee_agent_id && (
        <p className="mt-1.5 text-[11.5px] text-tertiary">{t('Assign a Bot to start.')}</p>
      )}
    </>
  )
}
