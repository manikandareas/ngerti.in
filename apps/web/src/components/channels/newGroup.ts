import { t } from '../../i18n'

let pending: string | undefined

export function inviteAfterCreation(sessionId: string) {
  pending = sessionId
}

export function takeGroupInvite(sessionId: string) {
  if (pending !== sessionId) return false
  pending = undefined

  return true
}

export function groupTitle(name?: string | null) {
  return name ? t('Group · {name}', { name }) : t('New Group Chat')
}
