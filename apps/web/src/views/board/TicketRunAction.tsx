import clsx from 'clsx'
import { Play, RotateCcw, Square } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'

import { runStatusLabel, runStatusTone } from './types'

import type { BoardCardItem } from './types'

const PILL = '!h-7 !rounded-full !gap-1.5 !px-3 !text-[12.5px]'

/** The run state and the one action that applies now, with the resume note when blocked. */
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
  const blocked = !card.start_requested && card.run_status === 'blocked'
  const label = runStatusLabel(card)

  let action = null

  if (card.start_requested) {
    const stopping = card.run_status === 'cancel_requested'

    action = (
      <Button
        size="sm"
        variant="secondary"
        className={PILL}
        disabled={busy || stopping}
        onClick={() => onCommand('stop')}
      >
        <Square className="h-2.5 w-2.5 fill-current text-status-danger" />
        {stopping ? t('Stopping…') : t('Stop')}
      </Button>
    )
  } else if (blocked) {
    action = (
      <Button
        size="sm"
        variant="primary"
        className={PILL}
        disabled={busy}
        onClick={() => onCommand('resume', resumeInfo.trim())}
      >
        <RotateCcw className="h-3 w-3" />
        {t('Resume')}
      </Button>
    )
  } else if (!card.is_done) {
    action = (
      <Button
        size="sm"
        variant="primary"
        className={PILL}
        disabled={busy || !card.assignee_agent_id}
        title={card.assignee_agent_id ? undefined : t('Assign a Bot to start.')}
        onClick={() => onCommand('start')}
      >
        <Play className="h-2.5 w-2.5 fill-current" />
        {card.run_status === 'unknown' ? t('Start again') : t('Start')}
      </Button>
    )
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line-control/60 bg-surface-raised">
      <div className="flex min-h-11 items-center gap-2 py-1.5 pl-3 pr-1.5">
        <StatusDot
          tone={card.run_status ? runStatusTone(card.run_status) : 'unread'}
          label={label}
          className={card.run_status === 'running' ? 'animate-pulse' : undefined}
        />
        <span
          className={clsx(
            'min-w-0 flex-1 truncate text-[13px]',
            card.run_status ? 'text-primary' : 'text-secondary',
          )}
        >
          {label}
        </span>
        {action}
      </div>
      {blocked && (
        <textarea
          value={resumeInfo}
          onChange={(e) => setResumeInfo(e.target.value)}
          rows={2}
          maxLength={8000}
          placeholder={t('Add what the Bot needs (optional)')}
          className="block w-full resize-none border-t border-line-control/60 bg-transparent px-3 py-2 text-[12.5px] text-primary outline-none focus-visible:shadow-none placeholder:text-tertiary"
        />
      )}
      {action && !card.start_requested && !blocked && !card.assignee_agent_id && (
        <p className="border-t border-line-control/60 px-3 py-1.5 text-[11.5px] text-tertiary">
          {t('Assign a Bot to start.')}
        </p>
      )}
    </div>
  )
}
