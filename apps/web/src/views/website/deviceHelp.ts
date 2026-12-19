import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import type { WebsiteDevice } from '../../workspace-oauth'

export function deviceHelp(state?: WebsiteDevice['state']) {
  switch (state) {
    case 'idle':
    case 'ready':
      return t('Login details stay on this Mac.')
    case 'computer_use':
      return t('Wait for Computer Use to finish before entering login details.')
    case 'locked':
      return t('Unlock your Mac Keychain and retry.')
    case 'unsupported':
      return workspaceDesktopBridge()
        ? t('Update and reopen Ngertiin Desktop to use Mac Keychain.')
        : t('Open Ngertiin Desktop on an Apple silicon Mac to save login details.')
    case undefined:
    case 'busy':
    case 'cancelled':
    case 'unavailable':
      return t('Could not connect to Mac Keychain. Check this Mac again.')
  }
}
