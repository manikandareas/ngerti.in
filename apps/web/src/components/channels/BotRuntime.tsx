import { t } from '../../i18n'
import { formatResetsIn, mostConstrainedWindow, quotaLeftPercent } from '../../lib/runtimeQuota'
import { AgentProviderIcon } from '../agent/panel/icons'
import { ModelSelector } from '../agent/panel/ModelSelector'
import { useSessionConfig } from '../agent/panel/useSessionConfig'

import type { ComposerProps } from '../agent/panel/composerProps'

export function BotRuntime({
  modelSession,
  runtimeControl,
}: Pick<ComposerProps, 'modelSession' | 'runtimeControl'>) {
  const runtime = runtimeControl?.value
  const session = runtime?.computerPending ? undefined : modelSession
  const control = useSessionConfig(session, false)
  const quota = runtime?.id ? runtimeControl?.quotas?.get(runtime.id) : undefined
  const limit = mostConstrainedWindow(quota)
  const used = limit ? 100 - quotaLeftPercent(limit) : 0

  if (!session) return null

  return (
    <section aria-label={t('Model settings')} className="bot-card space-y-3 px-3 py-3 text-sm">
      <div
        data-inline-toolbar=""
        className="bot-model flex min-w-0 items-center justify-between gap-3"
      >
        <span>{t('Model')}</span>
        <ModelSelector
          sidebar
          control={control}
          disabled={Boolean(session.lockedHint)}
          disabledHint={session.lockedHint}
        />
      </div>
      {runtime && (
        <div className="flex items-center justify-between gap-4">
          <span>{t('Computer')}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-secondary">
            <AgentProviderIcon provider={runtime.provider} className="size-3.5 shrink-0" />
            <span className="truncate" title={runtime.label}>
              {runtime.label}
            </span>
          </span>
        </div>
      )}
      {limit && (
        <div>
          <div className="flex items-center justify-between gap-2">
            <div>
              {t('Usage')}
              <div className="text-[13px] text-secondary">
                {[limit.label, formatResetsIn(limit.resetsAt)].filter(Boolean).join(' · ')}
              </div>
            </div>
            <span className="shrink-0 text-[13px] tabular-nums text-secondary">
              {t('{percent}% used', { percent: used })}
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={t('Usage')}
            aria-valuenow={used}
            className="mt-2 h-1 overflow-hidden rounded-full bg-state-selected"
          >
            <div className="h-full rounded-full bg-accent-primary" style={{ width: `${used}%` }} />
          </div>
        </div>
      )}
    </section>
  )
}
