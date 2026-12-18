import { useId, useState } from 'react'

import { SearchBox } from '../../components/Toolbar'
import type { AgentDevice } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { RegisteredLocalRuntimes } from './RegisteredLocalRuntimes'

import { AGENT_USAGE_COLUMNS, AgentUsageRow } from './AgentUsageRow'
import { AgentUsageSkeleton } from './AgentUsageSkeleton'
import { PanelHeading } from './RuntimePanel'

import type { RuntimeInstance, RuntimeQuota } from '../../types/runtime'

/** The agents themselves once any have loaded, else a skeleton or a hint. */
export function AgentList({
  teamId,
  loading,
  filter,
  onFilterChange,
  device,
  ...table
}: Parameters<typeof AgentUsageTable>[0] & {
  teamId: string
  loading: boolean
  filter: string
  onFilterChange?: (value: string) => void
  device?: AgentDevice
}) {
  const headingId = useId()
  const [providersOpen, setProvidersOpen] = useState(false)
  const desktop = workspaceDesktopBridge()
  const [all, setAll] = useState(false)
  const local = device
    ? table.instances.filter(
        ({ local }) =>
          local?.deviceId === device.deviceId &&
          (!device.ownerUserId || local.ownerUserId === device.ownerUserId),
      )
    : table.instances
  const instances = all ? table.instances : local

  return (
    <section aria-labelledby={headingId} className="@container t-agents-reveal">
      <PanelHeading
        id={headingId}
        title={t('Runtimes')}
        right={
          <div className="flex items-center gap-2">
            {(all || local.length !== table.instances.length) && (
              <button
                type="button"
                className="text-xs text-secondary hover:text-main"
                onClick={() => setAll(!all)}
              >
                {all ? t('Selected computer') : t('All runtimes')}
              </button>
            )}
            {desktop?.localRuntime && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setProvidersOpen(true)}
              >
                {t('Local providers')}
              </Button>
            )}
          </div>
        }
      />
      {onFilterChange && (filter || table.instances.length > 5) && (
        <div className="mb-2 flex">
          <SearchBox
            label={t('Search runtimes')}
            placeholder={t('Search runtimes')}
            filter={filter}
            onFilterChange={onFilterChange}
          />
        </div>
      )}
      {instances.length > 0 ? (
        <AgentUsageTable {...table} instances={instances} scoped={!!device && !all} />
      ) : (
        <AgentListPlaceholder loading={loading} filtered={Boolean(filter.trim())} />
      )}
      {providersOpen && (
        <Modal
          open
          title={t('Local providers')}
          width={520}
          onClose={() => setProvidersOpen(false)}
        >
          <div className="p-5">
            <RegisteredLocalRuntimes teamId={teamId} providersOnly />
          </div>
        </Modal>
      )}
    </section>
  )
}

/** One row per agent with where it runs and how much of its plan is left. */
function AgentUsageTable({
  scoped,
  instances,
  quotas,
  selectedId,
  onSelect,
}: {
  scoped?: boolean
  instances: readonly RuntimeInstance[]
  quotas: ReadonlyMap<string, RuntimeQuota>
  selectedId: string | null
  onSelect: (runtimeId: string) => void
}) {
  return (
    <div className="min-w-0">
      <div
        className={`grid ${AGENT_USAGE_COLUMNS} border-b border-line-control/60 px-1 py-2 text-xs text-tertiary`}
      >
        <span>{t('Runtime')}</span>
        <span className="hidden @3xl:block">{scoped ? t('Status') : t('Runs on')}</span>
        <span>{t('Usage')}</span>
        <span />
      </div>
      {instances.map((instance) => (
        <AgentUsageRow
          key={instance.id}
          scoped={scoped}
          instance={instance}
          quota={quotas.get(instance.id)}
          selected={selectedId === instance.id}
          onSelect={onSelect}
        />
      ))}
    </div>
  )
}

/** What the agent list shows before it has any agents: a skeleton, then a hint. */
function AgentListPlaceholder({ loading, filtered }: { loading: boolean; filtered: boolean }) {
  if (loading) return <AgentUsageSkeleton />
  // Anyone may add their own computer, so no one is sent to an administrator.
  const hint = filtered ? t('No matching runtimes.') : t('Add your first runtime to start a task.')

  return (
    <p className="rounded-xl border border-dashed border-line-control p-8 text-center text-sm text-tertiary">
      {hint}
    </p>
  )
}
