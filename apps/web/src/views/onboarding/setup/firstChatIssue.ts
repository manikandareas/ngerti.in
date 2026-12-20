import { t } from '../../../i18n'
import type { RuntimeInstance } from '../../../types/runtime'

export function firstChatIssue(
  instances: readonly RuntimeInstance[],
  connectionId?: string,
  scope: 'private' | 'workspace' = 'private',
) {
  for (const instance of instances) {
    if (!instance.chat || (scope === 'private' && !instance.chat.privateComputer)) continue
    for (const key of instance.chat.keys) {
      if (connectionId && key.connectionId !== connectionId) continue
      if (key.blocked === 'catalog_unavailable')
        return t('Update this computer to check which models are available.')
      if (key.blocked === 'model_unavailable' || key.blocked === 'models_required')
        return key.scope === 'org'
          ? t('Ask your team admin to enable a supported model for this account.')
          : t('Choose a supported model in the account settings.')
    }
  }
}
