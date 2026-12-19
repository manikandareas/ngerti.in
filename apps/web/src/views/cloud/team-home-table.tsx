import clsx from 'clsx'
import { Cable } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { CatalogBrowse } from './CatalogBrowse'
import { skills, templates } from './catalogContent'
import { Connections, CustomMcp } from './composio-catalog'
import { entryFor, instabox, matches, featuredApps } from './marketplace'
import { MarketplaceApp } from './MarketplaceApp'
import { DetailBack, DetailSection, MarketplaceDetail } from './MarketplaceDetail'
import { SkillPage } from './SkillPage'
import { TemplatePage } from './TemplatePage'
import { useCatalog, useInstalledSkills, useInventory } from './useCatalog'

import type { AppEntry } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'

export function IntegrationCatalog(props: TeamHomeViewProps & { onBind: () => void }) {
  const { team, page, navigate, filter, refreshKey, instaboxAccounts, onChanged } = props
  const { section, item } = page
  const tab =
    section === 'connected' || section === 'custom'
      ? 'connectors'
      : section === 'installed'
        ? 'skills'
        : section
  const discover = section === 'discover'
  const path = `/teams/${team.id}/composio-connectors`
  const { inventory, error, setError, reload } = useInventory(path, refreshKey)
  const [busy, setBusy] = useState(false)
  const [category, setCategory] = useState('')
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [chosen, setChosen] = useState<AppEntry>()
  const panel = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>())
  const view = `${section}/${item ?? ''}`

  useLayoutEffect(() => {
    const node = panel.current

    if (!node) return
    node.scrollTop = positions.current.get(view) ?? 0
    if (item) node.focus({ preventScroll: true })
    const savePosition = () => {
      if (!item) positions.current.set(view, node.scrollTop)
    }

    node.addEventListener('scroll', savePosition)

    return () => node.removeEventListener('scroll', savePosition)
  }, [view, item])
  const result = useCatalog(
    path,
    tab === 'connectors' && item ? item : filter,
    section === 'connectors' && !item ? category : '',
    section === 'connectors' && !item ? offset : 0,
    attempt + refreshKey,
    tab !== 'skills' && section !== 'custom' && (tab !== 'templates' || Boolean(item)),
  )
  const catalog = result?.catalog
  const skillStore = useInstalledSkills(team.id, discover || section === 'skills', refreshKey)
  const connections = inventory?.connections ?? []
  const direct = connections.filter(
    (row) =>
      row.direct &&
      (section === 'custom' || row.label.toLowerCase().includes(filter.trim().toLowerCase())),
  )
  const featured = featuredApps.flatMap((app) => {
    const toolkit = catalog?.featured?.find((entry) => entry.slug === app.slug)

    return toolkit ? [{ ...app, toolkit }] : []
  })
  const active = new Set(
    connections.filter((row) => !row.direct && row.status === 'active').map((row) => row.toolkit),
  )

  if (instaboxAccounts.length) active.add('instabox')
  const apps = new Map<string, AppEntry>()
  const allApps = [...featured, instabox, ...(catalog?.items ?? []).map(entryFor)]

  for (const app of allApps) {
    if (section === 'connected' && !active.has(app.slug)) continue
    if (!app.toolkit || app.provider) {
      if (!matches(app, filter)) continue
      if (
        section === 'connectors' &&
        (offset || (category && !app.toolkit?.categories.some((c) => c.id === category)))
      )
        continue
    }
    apps.set(app.slug, app)
  }
  for (const row of connections) {
    if (row.direct || section !== 'connected') continue
    const entry = allApps.find((app) => app.slug === row.toolkit) ?? {
      slug: row.toolkit,
      name: row.label,
      logo: row.logo,
      summary: 'Composio',
    }

    if (matches(entry, filter)) apps.set(entry.slug, entry)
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
      app={featured.find((app) => app.slug === entry.slug) ?? entry}
      loading={!result || (!inventory && !error)}
      connections={connections}
      actions={actions}
    />
  )
  const selectedBot = templates.find((bot) => bot.slug === item)
  const selectedSkill = skills.find((skill) => skill.slug === item)
  const selectedApp =
    allApps.find((app) => app.slug === item || (app.provider && app.provider === item)) ??
    featuredApps.find((app) => app.slug === item || app.provider === item) ??
    (chosen?.slug === item ? chosen : undefined) ??
    apps.get(item ?? '')
  const showApps = discover || section === 'connectors' || section === 'connected'
  const showError = (showApps || section === 'custom' || selectedBot) && (error || result?.error)
  const missing = (
    <p className="py-10 text-center text-secondary">{t('This item is unavailable.')}</p>
  )

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="selectable flex min-h-0 flex-1 flex-col overflow-y-auto text-[14px] outline-none scrollbar-thin"
    >
      <div
        className={clsx(
          'mx-auto flex w-full flex-col px-5 pb-10 pt-4 @lg:px-8 @4xl:px-12',
          item || section === 'custom' ? 'max-w-[1080px]' : 'max-w-[1192px]',
          section === 'installed' && 'min-h-[440px] flex-1',
        )}
      >
        {showError && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 text-xs text-status-warning"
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
        {item || section === 'custom' ? (
          <>
            {!(section === 'templates' && selectedBot) && <DetailBack onClick={props.back} />}
            {section === 'custom' ? (
              <MarketplaceDetail
                kind={t('Connector')}
                title={t('Custom MCP')}
                summary={t('Connect directly to a remote HTTPS MCP server.')}
                artwork={<Cable size={52} strokeWidth={1.5} />}
                tint="bg-avatar-mint"
                aside={
                  <DetailSection title={t('Connected servers')}>
                    {direct.length ? (
                      <Connections actions={actions} rows={direct} />
                    ) : (
                      <p className="text-secondary">{t('No MCP servers connected yet.')}</p>
                    )}
                  </DetailSection>
                }
              >
                {!inventory ? (
                  !error && t('Loading…')
                ) : actions.canConnect ? (
                  <CustomMcp actions={actions} />
                ) : (
                  <p className="py-4">{t('You do not have permission to add connections.')}</p>
                )}
              </MarketplaceDetail>
            ) : section === 'templates' ? (
              selectedBot ? (
                <TemplatePage
                  key={item}
                  bot={selectedBot}
                  back={props.back}
                  teamId={team.id}
                  active={active}
                  renderConnector={renderConnector}
                  onOpenBot={props.onOpenBot}
                />
              ) : (
                missing
              )
            ) : section === 'skills' ? (
              selectedSkill ? (
                <SkillPage
                  key={item}
                  skill={selectedSkill}
                  team={team}
                  inventory={skillStore}
                  navigate={navigate}
                />
              ) : (
                missing
              )
            ) : selectedApp ? (
              renderConnector(selectedApp)
            ) : result ? (
              missing
            ) : (
              <p role="status">{t('Loading…')}</p>
            )}
          </>
        ) : (
          <CatalogBrowse
            {...props}
            tab={tab}
            apps={apps}
            active={active}
            direct={direct}
            actions={actions}
            installed={skillStore.installed}
            catalog={catalog}
            loading={!inventory || (!result && section !== 'connected')}
            showError={Boolean(showError)}
            category={category}
            setCategory={setCategory}
            offset={offset}
            setOffset={setOffset}
            onChoose={setChosen}
            scrollToTop={() => panel.current?.scrollTo(0, 0)}
          />
        )}
      </div>
    </div>
  )
}
