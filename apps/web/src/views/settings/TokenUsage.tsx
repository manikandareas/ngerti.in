import { useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { useTeamUsageQuery } from '../../lib/query/usage'
import { AGENT_PROVIDER } from '../../types/runtime'

import { HeatmapSkeleton } from './AgentUsageSkeleton'
import {
  TOKEN_USAGE_GROUPS,
  formatTokens,
  formatUsd,
  previousTokenUsageWindow,
  tokenUsageLines,
  usageCacheCutoff,
} from './tokenUsagePresentation'
import { UsageSwitch } from './UsageControls'
import { providerColor, providerName, usageSeries } from './usageSeries'
import { UsageSplitChart } from './UsageSplitChart'
import { UsageTable, UsageTimeTable } from './UsageTable'

import type { UsageNames } from './tokenUsagePresentation'
import type { AgentProvider } from '../../types/runtime'
import type { UsageDimension } from '../../types/usage'

const usd = (n: number | undefined) => (n === undefined ? '—' : formatUsd(n))
const heading = 'text-[14px] font-medium text-main'
const note = 'py-8 text-center text-sm text-tertiary'

export function TokenUsage({
  teamId,
  span,
  hourly: requestHourly,
  metric,
  names,
  where,
  onFilter,
}: {
  teamId: string
  span: { from: string; to: string }
  hourly: boolean
  metric: 'cost' | 'tokens'
  names: UsageNames
  where: Partial<Record<UsageDimension, string>>
  onFilter: (dimension: UsageDimension, item: { label: string; value: string }) => void
}) {
  const [groupBy, setGroupBy] = useState<UsageDimension>('model')
  const [byTime, setByTime] = useState(false)
  const cost = metric === 'cost'
  const format = cost ? formatUsd : formatTokens
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const bucket = requestHourly ? 'hour' : 'day'
  const query = { ...span, ...where, detail: 'cost' as const }
  const series = useTeamUsageQuery(teamId, { ...query, bucket, timeZone, groupBy: 'provider' })
  const groups = useTeamUsageQuery(teamId, { ...query, groupBy })
  const previous = useTeamUsageQuery(teamId, {
    ...previousTokenUsageWindow(span),
    ...where,
    groupBy,
  })

  // Commit the three reads together. During a filter change each query can
  // independently hold its previous result, including a different time bucket.
  const [report, setReport] = useState<{
    series: NonNullable<typeof series.data>
    groups: NonNullable<typeof groups.data>
    previous: typeof previous.data
  }>()
  const updating =
    series.isPlaceholderData || groups.isPlaceholderData || previous.isPlaceholderData
  if (
    !updating &&
    series.data &&
    groups.data &&
    !previous.isPending &&
    (report?.series !== series.data ||
      report.groups !== groups.data ||
      report.previous !== previous.data)
  ) {
    setReport({ series: series.data, groups: groups.data, previous: previous.data })
  }

  if (series.isError || groups.isError)
    return (
      <p className={note} role="alert">
        {t('Couldn’t load token usage.')}{' '}
        <button
          className="underline"
          onClick={() => {
            void series.refetch()
            void groups.refetch()
          }}
        >
          {t('Try again')}
        </button>
      </p>
    )
  if (!report) return <HeatmapSkeleton rows={4} />
  const { rows, query: shown } = report.series
  const hourly = shown.bucket === 'hour'
  const shownGroup = report.groups.query.groupBy ?? groupBy

  if (!rows.length) return <p className={note}>{t('No token usage recorded in this range yet.')}</p>
  const {
    partial,
    priced,
    points,
    providers,
    total,
    tokens,
    read,
    input,
    write,
    output,
    savings,
    parts,
  } = usageSeries(rows, shown, hourly, cost)
  const value = (entry: { cost?: number; tokens: number }) => (cost ? entry.cost : entry.tokens)
  const lines = tokenUsageLines(
    report.groups.rows,
    shownGroup,
    { ...names, served: report.groups.names },
    report.previous?.rows,
  )

  if (cost) lines.sort((a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1))
  const types = [t('Cached input'), t('Uncached input'), t('Cache writes'), t('Output')]
  const values = cost ? parts : [read, input, write, output]
  const sum = values.reduce((n, v) => n + v, 0)
  const colors = [
    'rgb(var(--color-text-secondary))',
    'rgb(var(--color-data-1))',
    '#9470cb',
    '#4585dc',
  ]
  const timeLabel = hourly ? t('Hour') : t('Day')
  const title = {
    cost: hourly ? t('Hourly cost') : t('Daily cost'),
    tokens: hourly ? t('Hourly processed tokens') : t('Daily processed tokens'),
  }[metric]

  return (
    <div aria-busy={updating} className="space-y-8 text-[13px] tabular-nums">
      <section className="grid gap-7 @3xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div>
          <div className="text-[36px] leading-tight font-medium tracking-tight">
            {cost ? usd(priced ? total : undefined) : formatTokens(tokens)}
          </div>
          <div className="mt-1 text-xs text-tertiary">
            {cost ? t('API estimate') : t('Processed tokens')}
            {partial && cost ? ` · ${t('Priced models only')}` : ''}
          </div>
          <div className="mt-6 space-y-4">
            {providers.map(([key, entry]) => {
              const amount = value(entry)

              return (
                <div key={key}>
                  <div className="flex items-center gap-2 font-medium">
                    {Object.hasOwn(AGENT_PROVIDER, key) ? (
                      <AgentProviderIcon
                        provider={key as AgentProvider}
                        className="size-4"
                        style={{ color: providerColor(key) }}
                      />
                    ) : (
                      <span
                        className="size-3 rounded-full"
                        style={{ background: providerColor(key) }}
                      />
                    )}
                    <span className="truncate">{providerName(key)}</span>
                    <span className="ml-auto">{amount === undefined ? '—' : format(amount)}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-tertiary">
                    <span
                      className="h-0.5 w-4 rounded"
                      style={{ background: providerColor(key) }}
                    />
                    {amount !== undefined && total > 0
                      ? `${((amount / total) * 100).toFixed(1)}% · `
                      : ''}
                    {cost ? `${formatTokens(entry.tokens)} ${t('tokens')}` : usd(entry.cost)}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        <div className="min-w-0">
          <h2 className={heading}>{title}</h2>
          {priced || !cost ? (
            <UsageSplitChart
              points={points}
              providers={providers
                .filter(([, entry]) => value(entry) !== undefined)
                .map(([key]) => key)}
              cost={cost}
            />
          ) : (
            <p className={note}>{t('No list prices available for these models.')}</p>
          )}
        </div>
      </section>
      <section className="border-t border-line-control/60 pt-5">
        <h2 className={heading}>{t('Totals')}</h2>
        <dl className="mt-4 grid grid-cols-2 gap-4 @2xl:grid-cols-5">
          {[
            [t('Processed tokens'), formatTokens(tokens)],
            [t('Cached input'), formatTokens(read)],
            [t('Uncached input'), formatTokens(input)],
            [t('Output'), formatTokens(output)],
            [t('Cache savings'), usd(rows.some((r) => r.priced) ? savings : undefined)],
          ].map(([name, amount]) => (
            <div key={name}>
              <dt className="text-xs text-tertiary">{name}</dt>
              <dd className="mt-1 text-lg font-medium tracking-tight">{amount}</dd>
            </div>
          ))}
        </dl>
        {sum > 0 && (
          <div className="mt-7">
            <h3 className={heading}>{cost ? t('Cost by type') : t('Tokens by type')}</h3>
            <div className="t-usage-share mt-3 flex h-2.5 overflow-hidden rounded-sm">
              {values.map((v, i) => (
                <span
                  key={types[i]}
                  style={{ background: colors[i], width: `${(v / sum) * 100}%` }}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-secondary">
              {types.map((name, i) => (
                <span key={name} className="flex items-center gap-2">
                  <span className="size-2 rounded-sm" style={{ background: colors[i] }} />
                  {name} <span className="text-main">{format(values[i])}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={heading}>{t('Breakdown')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            {!byTime && (
              <AppSelect
                variant="toolbar"
                ariaLabel={t('Group by')}
                value={groupBy}
                options={[...TOKEN_USAGE_GROUPS]}
                onValueChange={(v) => setGroupBy(v as UsageDimension)}
              />
            )}
            <UsageSwitch
              label={t('Usage breakdown')}
              options={[
                { value: 'group', label: t('Group') },
                { value: 'time', label: timeLabel },
              ]}
              value={byTime ? 'time' : 'group'}
              onChange={(v) => setByTime(v === 'time')}
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          {byTime ? (
            <UsageTimeTable
              points={points}
              providers={providers.map(([key]) => key)}
              timeLabel={timeLabel}
              format={format}
            />
          ) : (
            <UsageTable
              lines={lines}
              total={total}
              cost={cost}
              group={shownGroup}
              comparison={Boolean(report.previous)}
              onOpen={(line) => {
                if (!updating) onFilter(shownGroup, { value: line.key, label: line.label })
              }}
            />
          )}
        </div>
        <p className="mt-4 text-xs leading-5 text-tertiary">
          {partial && `${t('Estimates exclude models without a list price.')} `}
          {t(
            'Tokens the team’s runtimes reported. Input includes cached tokens; cost is estimated at list prices. Before {date}, Input left out cached tokens; Total included them.',
            { date: usageCacheCutoff() },
          )}
        </p>
      </section>
    </div>
  )
}
