import { t } from '../../i18n'

import type { BotPresence } from '../../api'

/** "in 30 min", "5 min ago": a time near now, either way. */
export function fromNow(at: string | null | undefined): string {
  if (!at) return ''
  const minutes = Math.round((Date.parse(at) - Date.now()) / 60_000)
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })

  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute')
  if (Math.abs(minutes) < 1440) return format.format(Math.round(minutes / 60), 'hour')

  return format.format(Math.round(minutes / 1440), 'day')
}

export function presenceLabel(presence: BotPresence) {
  if (presence.state === 'online') return t('Online')
  if (presence.state === 'busy') return t('Busy')
  if (presence.reason === 'sign_in_required') return t('Needs sign-in')
  if (presence.reason === 'usage_limit') return t('Out of usage')

  return presence.reason === 'computer_offline' ? t('Offline') : t('Unavailable')
}
