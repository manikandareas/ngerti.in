import { t } from '../../../i18n'

import type { ModelControl } from './ModelSelector'
import type { SessionConfigPick } from '../../../api/session-config-types'
import type { CodeHost } from '../../../app/workspace/code/CodeContext'

export function codeDraftIssue(
  host: CodeHost | null,
  runtimeIssue: string | null,
  models: Pick<ModelControl, 'data' | 'loading' | 'saving' | 'error'>,
  pick: SessionConfigPick,
  otherComputer = false,
): { reason?: string; reset?: boolean; refreshing?: boolean } {
  if (!host?.draft) return {}
  if (!host.project) return { reason: t('Choose a project') }
  if (host.draft.models?.length) return {}
  if (otherComputer)
    return {
      reason: t(
        'This project is on another computer with no available runtime. Choose a local project or open its folder here.',
      ),
    }
  if (host.draft.bot) {
    if (!host.bot)
      return {
        reason: host.checkingBots
          ? t('Checking Bot…')
          : t('This Bot changed or is unavailable. Select it again or choose Direct harness.'),
      }
    if (runtimeIssue) return { reason: runtimeIssue }
  }
  const settings = Object.entries(pick).filter(
    ([kind, value]) => value && !(kind === 'model' && value === 'default'),
  )

  if (!settings.length || runtimeIssue) return {}
  // A refresh already shows a spinner in the model picker. Keep Send blocked
  // without moving its trigger away from the pointer as the menu opens.
  if (models.loading || models.saving)
    return { reason: t('Checking model settings…'), refreshing: models.saving }
  if (
    (models.data?.status !== 'ready' && models.data?.status !== 'dormant') ||
    settings.some(
      ([kind, value]) =>
        !models.data?.options.some(
          (option) => option.kind === kind && option.options.some((entry) => entry.value === value),
        ),
    )
  ) {
    return {
      reason: models.error ?? t('Some model settings are unavailable on this runtime.'),
      reset: true,
    }
  }

  return {}
}
