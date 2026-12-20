import clsx from 'clsx'
import { useLayoutEffect, useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { CatalogBrowse } from './CatalogBrowse'
import { skills, templates } from './catalogContent'
import { InstalledSkillPage } from './InstalledSkillPage'
import { entryFor, featuredApps, instabox, matches } from './marketplace'
import { MarketplaceApp } from './MarketplaceApp'
import { DetailBack } from './MarketplaceDetail'
import { McpPage } from './McpPage'
import { SkillPage } from './SkillPage'
import { TemplatePage } from './TemplatePage'
import { useCatalog, useInstalledSkills, useInventory, useMarketplaceRefresh } from './useCatalog'

import type { AppEntry } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'

export function IntegrationCatalog(props: TeamHomeViewProps & { onBind: () => void }) {
  const { team, page, filter, instaboxAccounts, onChanged } = props
  const { section, item, scope } = page
  const directory = section === 'discover' || section === 'connectors'
  const managing = section === 'installed' || section === 'connected' || section === 'mcps'
  const path = `/teams/${team.id}/composio-connectors`
  const { inventory, error, setError, reload, isFetching } = useInventory(props)
  const refreshMarketplace = useMarketplaceRefresh(props)
  const [busy, setBusy] = useState(false)
  const [category, setCategory] = useState('')
  const [offset, setOffset] = useState(0)
  const [chosen, setChosen] = useState<AppEntry>()
  const panel = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>())
  const view = [section, scope, item].join('/')

  useLayoutEffect(() => {
    const node = panel.current

    if (!node) return
    node.scrollTop = positions.current.get(view) ?? 0
    if (item || section === 'custom') node.focus({ preventScroll: true })
    const savePosition = () => {
      if (!item) positions.current.set(view, node.scrollTop)
    }

    node.addEventListener('scroll', savePosition)

    return () => node.removeEventListener('scroll', savePosition)
  }, [view, item, section])

  const browsing = section === 'connectors' && !item
  const selectedApp = chosen?.slug === item ? chosen : undefined
  const featuredItem = featuredApps.some((app) => app.slug === item || app.provider === item)
  const detailFilter = section === 'templates' || featuredItem ? '' : item
  const result = useCatalog(
    props,
    item ? (detailFilter ?? '') : filter,
    browsing ? category : '',
    browsing ? offset : 0,
    (directory || (Boolean(item) && (section === 'connected' || section === 'templates'))) &&
      !selectedApp?.toolkit &&
      item !== 'instabox',
  )
  const { catalog } = result
  const skillStore = useInstalledSkills(
    props,
    section === 'discover' ||
      section === 'skills' ||
      section === 'installed' ||
      (managing && !item),
  )
  const connections = inventory?.connections ?? []
  const direct = connections.filter((row) => row.direct)
  const active = new Set(
    connections.filter((row) => !row.direct && row.status === 'active').map((row) => row.toolkit),
  )
  const connected = new Map<string, AppEntry>()

  for (const row of connections) {
    if (row.direct) continue
    connected.set(
      row.toolkit,
      featuredApps.find((entry) => entry.slug === row.toolkit) ?? {
        slug: row.toolkit,
        name: row.label,
        logo: row.logo,
        summary: 'Composio',
      },
    )
  }
  if (instaboxAccounts.length) {
    active.add('instabox')
    connected.set('instabox', instabox)
  }
  const featured = featuredApps.flatMap((app) => {
    const toolkit = catalog?.featured?.find((entry) => entry.slug === app.slug)

    return toolkit ? [{ ...app, toolkit }] : []
  })
  const allApps = [...featured, instabox, ...(catalog?.items ?? []).map(entryFor)]
  const apps = allApps.filter((app) => {
    if (app.toolkit && !app.provider) return true
    if (
      browsing &&
      (offset || (category && !app.toolkit?.categories.some((c) => c.id === category)))
    )
      return false

    return matches(app, filter)
  })
  const refresh = () => {
    setError('')
    refreshMarketplace()
    onChanged()
  }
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
  const renderConnector = (entry: AppEntry) => (
    <MarketplaceApp
      {...props}
      key={entry.slug}
      app={featured.find((app) => app.slug === entry.slug) ?? entry}
      loading={result.loading || (!inventory && !error)}
      connections={connections}
      actions={actions}
    />
  )
  const bot = templates.find((entry) => entry.slug === item)
  const skill = skills.find((entry) => entry.slug === item)
  const server = direct.find((row) => row.id === item)
  const app =
    allApps.find((entry) => entry.slug === item || (entry.provider && entry.provider === item)) ??
    selectedApp ??
    featuredApps.find((entry) => entry.slug === item || entry.provider === item) ??
    connected.get(item ?? '')
  const showError = section !== 'skills' && section !== 'installed' && (error || result.error)
  const missing = (
    <p className="py-10 text-center text-secondary">{t('This item is unavailable.')}</p>
  )
  const loading = (
    <p role="status" className="text-secondary">
      {t('Loading…')}
    </p>
  )

  function content() {
    if (section === 'custom' || (section === 'mcps' && item)) {
      if (!inventory) return error ? null : loading
      if (item && !server) return missing

      return <McpPage server={server} direct={direct} actions={actions} back={props.back} />
    }
    if (!item)
      return (
        <CatalogBrowse
          {...props}
          apps={apps}
          connected={[...connected.values()].sort((a, b) => a.name.localeCompare(b.name))}
          active={active}
          direct={direct}
          canConnect={actions.canConnect}
          skillStore={skillStore}
          catalog={catalog}
          loading={directory ? result.loading : managing && !inventory}
          refreshing={result.fetching || isFetching || skillStore.isFetching}
          showError={Boolean(showError)}
          category={category}
          setCategory={setCategory}
          offset={offset}
          setOffset={setOffset}
          onChoose={setChosen}
          onRefresh={refresh}
          scrollToTop={() => panel.current?.scrollTo(0, 0)}
        />
      )
    if (section === 'templates')
      return bot ? (
        <TemplatePage
          {...props}
          key={item}
          bot={bot}
          onSkillsChanged={() => void skillStore.reload()}
          active={active}
          renderConnector={renderConnector}
        />
      ) : (
        missing
      )
    if (section === 'installed')
      return (
        <InstalledSkillPage
          {...props}
          key={view}
          inventory={skillStore}
          scope={scope ?? 'personal'}
          name={item}
        />
      )
    if (section === 'skills')
      return skill ? (
        <SkillPage {...props} key={item} skill={skill} inventory={skillStore} />
      ) : (
        missing
      )
    if (app) return renderConnector(app)

    return result.loading ? loading : missing
  }

  const detail = item || section === 'custom'
  const parent = props.parentSection ?? section
  const backToManage = parent === 'connected' || parent === 'mcps' || parent === 'installed'
  const titles = {
    skills: skill?.name,
    installed: item,
    custom: t('Custom MCP'),
    mcps: server?.label,
    connectors: app?.name,
    connected: app?.name,
    discover: app?.name,
    templates: bot?.name,
  }

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="selectable flex min-h-0 flex-1 flex-col overflow-y-auto text-[14px] text-primary outline-none scrollbar-thin"
    >
      <div
        className={clsx(
          'mx-auto w-full shrink-0 px-5 pb-12 @lg:px-8 @4xl:px-12',
          detail ? 'pt-3' : 'pt-6 @2xl:pt-10',
          detail && section !== 'installed' && section !== 'skills' && section !== 'templates'
            ? 'max-w-[830px]'
            : 'max-w-[908px]',
        )}
      >
        <div className="@container">
          {detail && !(section === 'templates' && bot) && (
            <DetailBack
              onClick={props.back}
              label={backToManage ? t('Manage') : t('Marketplace')}
              current={titles[section]}
            />
          )}
          {showError && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-3 text-xs text-status-warning"
            >
              {showError}
              <Button variant="secondary" size="sm" onClick={refresh}>
                {t('Retry')}
              </Button>
            </div>
          )}
          {content()}
        </div>
      </div>
    </div>
  )
}
