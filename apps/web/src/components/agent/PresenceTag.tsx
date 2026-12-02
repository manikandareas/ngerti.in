import { t } from '../../i18n'

import type { BotPresence } from '../../api/agent-types'

/** The dot and word a member list shows for a Bot (#3308). The colours keep the runtime
 *  menu's meanings: green can reply, amber needs a person or a wait, red cannot run. */
function look(presence: BotPresence): { color: string; label: string } {
  if (presence.state === 'online') return { color: 'cb-led-on', label: t('Online') }
  if (presence.state === 'busy') return { color: 'cb-led-on', label: t('Busy') }
  if (presence.reason === 'computer_offline') return { color: 'cb-led-off', label: t('Offline') }
  if (presence.reason === 'sign_in_required')
    return { color: 'cb-led-wait', label: t('Needs sign-in') }
  if (presence.reason === 'usage_limit') return { color: 'cb-led-wait', label: t('Out of usage') }

  return { color: 'cb-led-off', label: t('Unavailable') }
}

export function PresenceTag({ presence }: { presence: BotPresence }) {
  const { color, label } = look(presence)

  return (
    <span className="flex items-center gap-1.5 px-1.5 text-[12px] text-tertiary">
      <span className={`cb-led ${color} ${presence.state === 'busy' ? 'cb-led-blink' : ''}`} />
      {label}
    </span>
  )
}
