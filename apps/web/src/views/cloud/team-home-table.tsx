import { t } from '../../i18n'

import { ComposioCatalog } from './composio-catalog'
import { InstalledList } from './team-home-installed'

import type { IntegrationPlatformRow } from './team-home-bind'

export function IntegrationCatalog({
  teamId,
  visibleRows,
  loading,
  filter,
  onFilterChange,
  onOpen,
}: {
  teamId: string
  visibleRows: IntegrationPlatformRow[]
  loading: boolean
  filter: string
  onFilterChange: (filter: string) => void
  onOpen: (rows: IntegrationPlatformRow[]) => void
}) {
  return (
    <div className="connector-quiet-focus flex-1 overflow-y-auto">
      <div className="w-full px-8 pb-8 pt-2 selectable">
        <header className="mb-8">
          <h1 className="text-[24px] font-medium tracking-[-0.025em] text-main">
            {t('Connectors')}
          </h1>
          <p className="mb-5 mt-1.5 text-[13.5px] text-secondary">
            {t('Connect Ngertiin to your code, data, cloud, and everyday tools.')}
          </p>
          <input
            type="search"
            aria-label={t('Search connectors')}
            placeholder={t('Search connectors')}
            value={filter}
            onChange={(event) => onFilterChange(event.target.value)}
            className="h-8 w-full rounded-lg border border-line-control/55 bg-transparent px-3 text-[12.5px]"
          />
        </header>
        {(loading || visibleRows.length > 0) && (
          <section>
            <h2 className="border-b border-line-control/55 pb-2.5 text-[13px] font-medium text-main">
              {t('Installed')}
            </h2>
            <div className="flex min-h-[76px] flex-wrap items-center gap-2 py-4">
              <InstalledList loading={loading} rows={visibleRows} filter={filter} onOpen={onOpen} />
            </div>
          </section>
        )}
        <ComposioCatalog key={teamId} teamId={teamId} filter={filter} />
      </div>
    </div>
  )
}
