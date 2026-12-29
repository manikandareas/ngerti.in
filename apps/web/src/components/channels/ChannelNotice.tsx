import { Ban, Clock, Pause } from 'lucide-react'

import { t } from '../../i18n'

import type { AgentTimelineEvent } from '../../api'

function notice(event: AgentTimelineEvent) {
  if (event.kind !== 'permission_not_granted')
    return {
      Icon: Pause,
      text: t(
        'Bots paused after {count} replies to each other. They pick up again when someone posts.',
        { count: event.turns ?? 10 },
      ),
    }
  if (event.outcome === 'expired') return { Icon: Clock, text: t('Request expired') }

  return { Icon: Ban, text: t('Permission denied') }
}

/** A line from the chat itself. A permission result never repeats the command. */
export function ChannelNotice({ event }: { event: AgentTimelineEvent }) {
  const { Icon, text } = notice(event)

  return (
    <div className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-surface-sunken" />
      <span className="flex items-center gap-1.5 rounded-full border border-line-control/60 bg-main px-3 py-1 text-[12px] text-secondary">
        <Icon className="h-3 w-3 shrink-0 text-warning" strokeWidth={2.5} />
        {text}
      </span>
      <span className="h-px flex-1 bg-surface-sunken" />
    </div>
  )
}
