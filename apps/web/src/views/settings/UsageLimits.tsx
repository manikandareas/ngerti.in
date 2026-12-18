import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import { useEffect, useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { t } from '../../i18n'
import { useRuntimeQuotasQuery } from '../../lib/query/runtime'
import { formatResetsDuration, quotaLeftPercent, quotaSharedWith } from '../../lib/runtimeQuota'

import { agentDisplayName } from './agentPresentation'
import { RuntimeDetailsPanel } from './AgentSection'
import { HeatmapSkeleton } from './AgentUsageSkeleton'
import { providerColor } from './usageSeries'

import type { RuntimeInstance, RuntimeQuotaWindow } from '../../types/runtime'

function LimitWindow({
  window,
  now,
  color,
}: {
  window: RuntimeQuotaWindow
  now: Date
  color: string
}) {
  const left = quotaLeftPercent(window)
  const reset = formatResetsDuration(window.resetsAt, now)
  const remaining = Date.parse(window.resetsAt ?? '') - now.getTime()
  const hours = window.label.startsWith('Weekly') ? 168 : window.label === '5-hour' ? 5 : 0
  const timeLeft = hours ? (remaining / (hours * 3_600_000)) * 100 : NaN
  const pace = timeLeft > 0 && timeLeft <= 100 ? timeLeft : null
  const ahead = pace !== null && left < pace
  const Trend = ahead ? TrendingUp : TrendingDown
  const hint =
    pace === null ? undefined : t('{percent}% of the time left', { percent: Math.round(pace) })

  return (
    <div className="grid items-center gap-3 rounded-xl border border-line-control/70 px-4 py-3.5 @md:grid-cols-[11rem_1fr]">
      <div>
        <div className="text-[13px] font-medium">
          {window.label === '5-hour' ? t('Session') : window.label}
        </div>
        <div className="mt-1 flex items-baseline gap-2 text-[13px] text-tertiary">
          <span className="text-[28px] leading-8 font-medium tracking-tight text-main">
            {left}%
          </span>
          {t('left')}
          {pace !== null && (
            <span title={hint} className="self-center">
              <Trend
                className={ahead ? 'size-3.5 text-warning' : 'size-3.5'}
                aria-label={ahead ? t('Using quota faster than time elapsed') : t('On pace')}
              />
            </span>
          )}
        </div>
      </div>
      <div
        title={[hint, reset && window.resetsAt && new Date(window.resetsAt).toLocaleString()]
          .filter(Boolean)
          .join(' · ')}
        className="relative h-8 overflow-hidden rounded-md"
        style={{ color }}
      >
        <div
          className="absolute inset-y-0 right-0 opacity-25"
          style={{
            left: `${left}%`,
            background: 'repeating-linear-gradient(-45deg,currentColor 0 1px,transparent 1px 5px)',
          }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-md bg-current opacity-40"
          style={{ width: `${left}%` }}
        />
        {pace !== null && (
          <span
            className="absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded bg-current text-main ring-2 ring-surface-canvas"
            style={{ left: `${pace}%` }}
          />
        )}
        {reset && (
          <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1 rounded bg-surface-canvas/90 px-1.5 py-0.5 text-[11px] text-main tabular-nums">
            <RefreshCw className="size-3" />
            {reset}
          </span>
        )}
      </div>
    </div>
  )
}

export function UsageLimits({
  teamId,
  instances,
  loading,
  error,
  isAdmin,
}: {
  teamId: string
  instances: RuntimeInstance[]
  loading: boolean
  error: string | null
  isAdmin: boolean
}) {
  const quotas = useRuntimeQuotasQuery(teamId)
  const [now, setNow] = useState(() => new Date())
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000)

    return () => clearInterval(timer)
  }, [])
  if (loading || quotas.isPending) return <HeatmapSkeleton rows={3} />
  const available = instances.flatMap((runtime) => {
    const quota = quotas.data?.get(runtime.id)

    return quota?.available && quota.windows.length ? [{ runtime, quota }] : []
  })
  const instance = available.find(({ runtime }) => runtime.id === selected)?.runtime

  return (
    <div className="flex flex-col gap-4 @3xl:flex-row @3xl:items-start">
      <div className="min-w-0 flex-1 space-y-8">
        {(error || quotas.isError) && (
          <p role="alert" className="text-sm text-error">
            {error ?? t('Couldn’t refresh limits.')}
          </p>
        )}
        {available.map(({ runtime: i, quota }) => {
          const shared = quotaSharedWith(quota)

          return (
            <section key={i.id} className="space-y-3">
              <button
                type="button"
                onClick={() => setSelected(i.id)}
                className="flex items-center gap-2 text-sm font-medium hover:underline"
              >
                <AgentProviderIcon
                  provider={i.provider}
                  className="size-5"
                  style={{ color: providerColor(i.provider) }}
                />
                {agentDisplayName(i)}
                <span className="text-xs font-normal text-tertiary">
                  {[quota.plan, i.local?.deviceLabel, quota.offline ? t('Offline') : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </button>
              {quota.windows.map((w) => (
                <LimitWindow key={w.id} window={w} now={now} color={providerColor(i.provider)} />
              ))}
              {shared && <p className="text-xs text-tertiary">{shared}</p>}
            </section>
          )
        })}
        {!available.length && !error && !quotas.isError && (
          <p className="text-sm text-secondary">{t('No limits available.')}</p>
        )}
      </div>
      {instance && (
        <RuntimeDetailsPanel
          teamId={teamId}
          instance={instance}
          quota={quotas.data?.get(instance.id)}
          isAdmin={isAdmin}
          open
          onClose={() => setSelected(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              setSelected(null)
            }
          }}
        />
      )}
    </div>
  )
}
