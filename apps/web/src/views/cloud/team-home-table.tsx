import { Search } from 'lucide-react'
import { useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { credentialFor } from '../settings/personalCredentials'
import { inputClasses } from '../settings/styles'

import { CatalogPicker } from './CatalogPicker'
import { Connections, CustomMcp } from './composio-catalog'
import { button } from './ConnectorLogo'
import { entryFor, instabox, matches, personalApps } from './marketplace'
import { MarketplaceApp } from './MarketplaceApp'
import { useCatalog, useInventory } from './useCatalog'

import type { AppEntry } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'

const tabs = { explore: t('Explore'), connected: t('Connected'), custom: t('Custom MCP') }

export function IntegrationCatalog({
  team,
  initialApp,
  githubInstallations,
  linearWorkspaces,
  instaboxAccounts,
  onOpenSettingsSection,
  onOpenConnectorInfo,
  onBind,
  onChanged,
}: Pick<
  TeamHomeViewProps,
  | 'team'
  | 'initialApp'
  | 'githubInstallations'
  | 'linearWorkspaces'
  | 'instaboxAccounts'
  | 'onOpenSettingsSection'
  | 'onOpenConnectorInfo'
  | 'onChanged'
> & { onBind: () => void }) {
  const path = `/teams/${team.id}/composio-connectors`
  const custom = initialApp === 'custom-mcp'
  const initial = [...personalApps, instabox].find(
    (entry) => entry.slug === initialApp || (entry.provider && entry.provider === initialApp),
  )
  const [tab, setTab] = useState<keyof typeof tabs>(custom ? 'custom' : 'explore')
  const [filter, setFilter] = useState(initial || custom ? '' : (initialApp ?? ''))
  const { personal, inventory, error, setError, reload } = useInventory(path)
  const [busy, setBusy] = useState(false)
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [selected, setSelected] = useState<AppEntry | string | undefined>(
    custom ? undefined : (initial ?? initialApp),
  )
  const panel = useRef<HTMLDivElement>(null)
  const result = useCatalog(path, filter, category, page, attempt)
  const catalog = result?.catalog
  const connections = inventory?.connections ?? []
  const direct = connections.filter((row) => row.direct)
  const featured = personalApps.map((app) => ({
    ...app,
    toolkit: catalog?.featured?.find((item) => item.slug === app.slug),
  }))
  const apps = new Map<string, AppEntry>()
  const active = new Set<string>()
  const installed = new Set<string>()

  for (const app of featured) {
    if (app.provider && credentialFor(personal, app.provider, team.id)) active.add(app.slug)
    if (
      !page &&
      matches(app, filter) &&
      (!category || app.toolkit?.categories.some((c) => c.id === category))
    )
      apps.set(app.slug, app)
  }
  if (githubInstallations.length) active.add('github')
  if (linearWorkspaces.length) active.add('linear')
  if (instaboxAccounts.length) active.add('instabox')
  if (!category && !page && matches(instabox, filter)) apps.set('instabox', instabox)
  for (const item of catalog?.items ?? [])
    if (!apps.has(item.slug)) apps.set(item.slug, entryFor(item))
  for (const row of connections) {
    if (row.direct) continue
    installed.add(row.toolkit)
    if (row.status === 'active') active.add(row.toolkit)
  }
  for (const slug of active) installed.add(slug)
  if (tab === 'connected') {
    apps.clear()
    for (const app of [...featured, instabox]) if (installed.has(app.slug)) apps.set(app.slug, app)
    for (const row of connections) {
      if (!row.direct && !apps.has(row.toolkit))
        apps.set(row.toolkit, {
          slug: row.toolkit,
          name: row.label,
          logo: row.logo,
          summary: 'Composio',
          toolkit: catalog?.items.find((item) => item.slug === row.toolkit),
        })
    }
    for (const [slug, app] of apps) if (!matches(app, filter)) apps.delete(slug)
  }
  const app =
    typeof selected === 'string'
      ? apps.get(selected)
      : selected?.provider
        ? featured.find((a) => a.slug === selected.slug)
        : selected
  const actions = {
    path,
    busy,
    canConnect: inventory?.canConnect === true,
    canManageTeam: inventory?.canManageTeam === true,
    perform: async (action: () => Promise<unknown>) => {
      setBusy(true)
      setError('')
      try {
        await action()
        await reload()
        onChanged()
      } catch (err) {
        setError(parseAtlasError(err).message)
      } finally {
        setBusy(false)
      }
    },
  }
  const move = (next: AppEntry | undefined) => {
    setSelected(next)
    if (panel.current) {
      panel.current.scrollTop = 0
      panel.current.focus()
    }
  }
  const customRows = direct.filter((row) =>
    row.label.toLowerCase().includes(filter.trim().toLowerCase()),
  )

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="selectable min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-1 outline-none sm:px-8"
    >
      {(error || result?.error) && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 text-xs text-warning"
        >
          {error || result?.error}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setAttempt((v) => v + 1)
              void reload()
            }}
          >
            {t('Retry')}
          </Button>
        </div>
      )}
      {app ? (
        <MarketplaceApp
          team={team}
          app={app}
          personal={personal}
          connections={connections}
          actions={actions}
          onBack={() => move(undefined)}
          onBind={onBind}
          githubInstallations={githubInstallations}
          linearWorkspaces={linearWorkspaces}
          instaboxAccounts={instaboxAccounts}
          onOpenSettingsSection={onOpenSettingsSection}
          onOpenConnectorInfo={onOpenConnectorInfo}
          onChanged={() => {
            void reload()
            onChanged()
          }}
        />
      ) : (
        <>
          <h1 className="mb-4 text-[24px] font-medium tracking-[-0.025em] text-main">
            {t('Marketplace')}
          </h1>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line-control/55 pb-3">
            <div className="flex flex-wrap gap-0.5 rounded-lg bg-surface-sunken p-0.5">
              {(Object.keys(tabs) as (keyof typeof tabs)[]).map((key) => (
                <button
                  key={key}
                  aria-pressed={tab === key}
                  onClick={() => {
                    setTab(key)
                    setCategory('')
                    setPage(0)
                    setSelected(undefined)
                    setFilter('')
                  }}
                  className={`rounded-md px-3 py-1.5 text-[12.5px] font-medium ${tab === key ? 'bg-surface-raised text-main shadow-sm' : 'text-secondary hover:text-main'}`}
                >
                  {tabs[key]}
                </button>
              ))}
            </div>
            <label className="relative w-full max-w-[270px]">
              <Search
                size={14}
                className="pointer-events-none absolute left-2.5 top-2.5 text-tertiary"
              />
              <input
                type="search"
                aria-label={t('Search apps')}
                placeholder={t('Search apps')}
                value={filter}
                onChange={(e) => {
                  setPage(0)
                  setSelected(undefined)
                  setFilter(e.target.value)
                }}
                className={`${inputClasses} pl-8`}
              />
            </label>
          </div>
          {tab === 'explore' && catalog && catalog.categories.length > 0 && (
            <select
              aria-label={t('Connector category')}
              className={`${button} mb-3 max-w-full`}
              value={category}
              onChange={(e) => {
                setSelected(undefined)
                setCategory(e.target.value)
                setPage(0)
              }}
            >
              <option value="">{t('All categories')}</option>
              {catalog.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {tab !== 'custom' && (
            <CatalogPicker apps={[...apps.values()]} connected={active} onOpen={move} />
          )}
          {tab !== 'explore' && <Connections actions={actions} rows={customRows} />}
          {tab === 'custom' && <CustomMcp actions={actions} />}
          {tab !== 'custom' && (!result || !inventory || !personal) && !error && (
            <p role="status" className="py-4 text-xs text-secondary">
              {t('Loading…')}
            </p>
          )}
          {tab !== 'custom' &&
            result &&
            inventory &&
            personal &&
            !apps.size &&
            !(tab === 'connected' && customRows.length) && (
              <p className="py-10 text-center text-[13px] text-secondary">
                {filter || category ? t('No matching apps') : t('No apps connected yet.')}
              </p>
            )}
          {tab === 'explore' && catalog && catalog.total > 48 && (
            <div className="mt-4 flex items-center justify-end gap-2 text-xs text-secondary">
              <Button
                variant="secondary"
                size="sm"
                disabled={!page}
                onClick={() => setPage(page - 1)}
              >
                {t('Previous')}
              </Button>
              {page + 1} / {Math.ceil(catalog.total / 48)}
              <Button
                variant="secondary"
                size="sm"
                disabled={(page + 1) * 48 >= catalog.total}
                onClick={() => setPage(page + 1)}
              >
                {t('Next')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
