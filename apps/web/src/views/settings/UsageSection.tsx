import { RefreshCw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { useAccountLabelledInstances } from '../../hooks/useAccountLabelledInstances'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useTeamUsageQuery } from '../../lib/query/usage'

import { visibleAgent } from './agentPresentation'
import { SettingsPageFrame } from './SettingsPageFrame'
import { TokenUsage } from './TokenUsage'
import {
  clearFilter,
  filterQuery,
  toggleFilter,
  tokenUsageWindow,
  usageLabel,
} from './tokenUsagePresentation'
import { UsageSwitch } from './UsageControls'
import { ComputerFilter, UsageFilterBar } from './UsageFilters'
import { UsageLimits } from './UsageLimits'
import { providerName } from './usageSeries'

import type { UsageFilters } from './tokenUsagePresentation'

const metrics = [
  { value: 'cost', label: t('Cost') },
  { value: 'tokens', label: t('Tokens') },
  { value: 'limits', label: t('Limits') },
] as const
const periods = [
  { value: 1, label: t('Past 24h') },
  { value: 7, label: t('7 days') },
  { value: 30, label: t('30 days') },
  { value: 90, label: t('90 days') },
]

type Metric = (typeof metrics)[number]['value']

function metricForRow(row?: string): Metric {
  if (row === t('Token usage')) return 'tokens'

  return metrics.find((m) => m.label === row)?.value ?? 'cost'
}

export function UsageSection({
  teamId,
  target,
  isAdmin,
}: {
  teamId: string
  target: { row: string } | null
  isAdmin: boolean
}) {
  const [selection, select] = useState<{ target: typeof target; metric: Metric }>({
    target: null,
    metric: 'cost',
  })
  const setMetric = (metric: Metric) => select({ target, metric })
  const metric = selection.target === target ? selection.metric : metricForRow(target?.row)
  const [period, setPeriod] = useState(30)
  const [filters, setFilters] = useState<UsageFilters>({})
  const selectedComputers = filters.computer ?? []
  const [provider, setProvider] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const span = useMemo(() => tokenUsageWindow(now, period), [now, period])
  const catalog = useRuntimeInstances(teamId)
  const instances = useAccountLabelledInstances(catalog.instances).filter(visibleAgent)
  const names = { runtimes: new Map(instances.map((i) => [i.id, i.label])) }
  const computers = useTeamUsageQuery(teamId, { ...span, groupBy: 'computer' })
  const providers = useTeamUsageQuery(teamId, { ...span, groupBy: 'provider' })
  const devices = new Map<string, string>()
  const sources = new Set<string>()

  for (const instance of instances) {
    if (instance.local) devices.set(instance.local.deviceId, instance.local.deviceLabel)
    sources.add(instance.provider)
  }
  for (const { keys } of computers.data?.rows ?? []) {
    if (keys.computer && !devices.has(keys.computer))
      devices.set(
        keys.computer,
        usageLabel(keys.computer, 'computer', { ...names, served: computers.data?.names }),
      )
  }
  for (const { keys } of providers.data?.rows ?? []) if (keys.provider) sources.add(keys.provider)
  for (const selected of selectedComputers) devices.set(selected.value, selected.label)
  if (provider) sources.add(provider)
  const scope = provider ? { provider } : {}
  const limits = metric === 'limits'

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.isComposing ||
        !(event.target instanceof HTMLElement) ||
        event.target.closest(
          'input,textarea,select,[contenteditable=true],[role=menu],[role=listbox],[role=dialog]',
        )
      )
        return
      if (event.metaKey || event.ctrlKey) {
        const shortcutPeriod = periods.find((_, i) => event.code === `Digit${String(i + 1)}`)

        if (!limits && event.shiftKey && shortcutPeriod) {
          event.preventDefault()
          setPeriod(shortcutPeriod.value)
        }

        return
      }
      const match = metrics.find((m) => m.value.startsWith(event.key.toLowerCase()))

      if (match && !event.shiftKey) {
        event.preventDefault()
        select({ target, metric: match.value })
      }
    }
    window.addEventListener('keydown', shortcut)

    return () => window.removeEventListener('keydown', shortcut)
  }, [limits, target])

  async function refresh() {
    setRefreshing(true)
    setNow(new Date())
    try {
      const kinds = limits ? ['runtime-quotas', 'runtime-instances'] : ['team-usage']

      await queryClient.invalidateQueries({
        queryKey: queryKeys.team(teamId),
        predicate: (query) => kinds.includes(String(query.queryKey[2])),
      })
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <SettingsPageFrame
      title={t('Usage')}
      searchable={false}
      filter=""
      onFilterChange={() => {}}
      inset={false}
    >
      {(header) => (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-12 lg:px-8">
          <div className="@container mx-auto w-full max-w-5xl">
            {header}
            <div className="mb-7 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-line-control/60 pb-4">
              <div className="-ml-1.5 flex min-w-0 flex-wrap items-center gap-1">
                <ComputerFilter
                  devices={devices}
                  selected={selectedComputers}
                  onToggle={(item) =>
                    setFilters((current) =>
                      item
                        ? toggleFilter(current, 'computer', item)
                        : clearFilter(current, 'computer'),
                    )
                  }
                />
                <span className="text-tertiary/60">/</span>
                <AppSelect
                  ariaLabel={t('Provider')}
                  variant="toolbar"
                  className="max-w-44"
                  value={provider}
                  onValueChange={setProvider}
                  options={[
                    { value: '', label: t('All providers') },
                    ...[...sources].map((value) => ({ value, label: providerName(value) })),
                  ]}
                />
                {!limits && (
                  <UsageFilterBar
                    teamId={teamId}
                    span={span}
                    names={names}
                    scope={scope}
                    filters={filters}
                    onChange={setFilters}
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {!limits && (
                  <UsageSwitch
                    options={periods}
                    label={t('Usage period')}
                    value={period}
                    onChange={setPeriod}
                  />
                )}
                <div className="flex items-center gap-1.5">
                  <UsageSwitch
                    options={metrics}
                    label={t('Usage metric')}
                    value={metric}
                    onChange={setMetric}
                  />
                  <button
                    type="button"
                    aria-label={limits ? t('Refresh limits') : t('Refresh usage')}
                    disabled={refreshing}
                    onClick={() => void refresh()}
                    className="rounded-md p-2 text-tertiary hover:bg-state-hover hover:text-main"
                  >
                    <RefreshCw className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'} />
                  </button>
                </div>
              </div>
            </div>
            {limits ? (
              <UsageLimits
                teamId={teamId}
                isAdmin={isAdmin}
                loading={catalog.loading}
                error={catalog.error}
                instances={instances.filter(
                  (i) =>
                    (!selectedComputers.length ||
                      selectedComputers.some(
                        ({ value }) => value === i.local?.deviceId || value === i.computerId,
                      )) &&
                    (!provider || i.provider === provider),
                )}
              />
            ) : (
              <TokenUsage
                teamId={teamId}
                span={span}
                hourly={period === 1}
                metric={metric}
                names={names}
                where={{ ...filterQuery(filters), ...scope }}
                onFilter={(dimension, item) => {
                  setFilters((current) => toggleFilter(current, dimension, item))
                }}
              />
            )}
          </div>
        </div>
      )}
    </SettingsPageFrame>
  )
}
