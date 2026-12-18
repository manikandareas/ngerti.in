import clsx from 'clsx'
import { Download, Loader2, Zap } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Select, filterTriggerClass } from '../../components/ui/decision-select'
import { t } from '../../i18n'
import { UsageSwitch } from '../settings/UsageControls'

import { RANGE_LABEL } from './shared'

import type { Range, Scope, Tab } from './shared'

export function AuditRangeSelect({
  range,
  onChange,
}: {
  range: Range
  onChange: (value: Range) => void
}) {
  return (
    <Select
      label={t('Time range')}
      value={range}
      options={Object.keys(RANGE_LABEL)}
      optionLabel={(value) => RANGE_LABEL[value as Range]}
      onValueChange={(value) => onChange(value as Range)}
      triggerClassName={filterTriggerClass}
    />
  )
}

export function AuditFilterControls({
  tab,
  setTab,
  scope,
  setScope,
  mutationsOnly,
  setMutationsOnly,
  setSelectedSessionIds,
}: {
  tab: Tab
  setTab: (tab: Tab) => void
  scope: Scope
  setScope: (scope: Scope) => void
  mutationsOnly: boolean
  setMutationsOnly: (update: (v: boolean) => boolean) => void
  setSelectedSessionIds: (ids: Set<string>) => void
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line-control/60 pb-3">
      <UsageSwitch<Tab>
        label={t('Activity')}
        value={tab}
        options={[
          { value: 'conversations', label: t('Tasks') },
          { value: 'events', label: t('All events') },
        ]}
        onChange={(next) => {
          setTab(next)
          if (next !== 'conversations') setSelectedSessionIds(new Set())
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <UsageSwitch<Scope>
          label={t('Scope')}
          value={scope}
          options={[
            { value: 'team', label: t('Team') },
            { value: 'mine', label: t('Mine') },
          ]}
          onChange={(next) => {
            setScope(next)
            setSelectedSessionIds(new Set())
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={mutationsOnly}
          onClick={() => {
            setMutationsOnly((v) => !v)
            setSelectedSessionIds(new Set())
          }}
          className={clsx(
            'border',
            mutationsOnly
              ? 'border-status-warning/40 bg-status-warning/10 text-status-warning'
              : 'border-line-control',
          )}
          title={t('Only mutations (skill changes, bash, outbound messages)')}
        >
          <Zap size={14} strokeWidth={1.8} />
          {t('Mutations only')}
        </Button>
      </div>
    </div>
  )
}

export function AuditExportButton({
  exporting,
  onExport,
}: {
  exporting: boolean
  onExport: () => void
}) {
  return (
    <Button
      variant="primary"
      size="sm"
      disabled={exporting}
      onClick={onExport}
      className="shrink-0"
      title={t(
        'Export a verifiable compliance evidence package for everything matching the current filters',
      )}
    >
      {exporting ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={2} />
      ) : (
        <Download className="h-3.5 w-3.5" strokeWidth={2} />
      )}
      {exporting ? t('Exporting…') : t('Export all')}
    </Button>
  )
}
