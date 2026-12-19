import clsx from 'clsx'
import { Blocks, Compass, Plus, Search, Sparkles, Users } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { TeamSkillsView } from '../TeamSkillsView'

import { skills, templates } from './catalogContent'
import { AppLogo, CatalogCard, CatalogGroup, SkillIcon, TemplateCard } from './CatalogPicker'
import { Connections } from './composio-catalog'
import { matches } from './marketplace'

import type { CatalogActions } from './composio-catalog'
import type { AppEntry, Catalog, Connection } from './marketplace'
import type { MarketplacePage, TeamHomeViewProps } from './team-home-props'
import type { useInstalledSkills } from './useCatalog'

const tabs = [
  { key: 'discover', label: t('Discover'), icon: Compass },
  { key: 'connectors', label: t('Connectors'), icon: Blocks },
  { key: 'skills', label: t('Skills'), icon: Sparkles },
  { key: 'templates', label: t('Bot Templates'), icon: Users },
] as const

type Props = Pick<
  TeamHomeViewProps,
  'teamId' | 'currentUserId' | 'onChat' | 'refreshKey' | 'filter' | 'page' | 'navigate'
> & {
  apps: Map<string, AppEntry>
  active: Set<string>
  tab: (typeof tabs)[number]['key']
  direct: Connection[]
  actions: CatalogActions
  installed: ReturnType<typeof useInstalledSkills>['installed']
  catalog?: Catalog
  loading: boolean
  showError: boolean
  category: string
  setCategory: (value: string) => void
  offset: number
  setOffset: (page: number) => void
  onChoose: (entry: AppEntry) => void
  scrollToTop: () => void
}

export function CatalogBrowse({
  teamId,
  currentUserId,
  onChat,
  refreshKey,
  filter,
  page,
  navigate,
  apps,
  active,
  tab,
  direct,
  actions,
  installed,
  catalog,
  loading,
  showError,
  category,
  setCategory,
  offset,
  setOffset,
  onChoose,
  scrollToTop,
}: Props) {
  const { section } = page
  const discover = section === 'discover'
  const changeSection = (next: MarketplacePage['section']) => {
    setOffset(0)
    setCategory('')
    navigate({ section: next })
  }
  const bots = templates.filter((bot) => matches(bot, filter))
  const packages = skills.filter((skill) => matches(skill, filter))
  const showApps = discover || section === 'connectors' || section === 'connected'
  const showTemplates = section === 'templates' || discover
  const showSkills = section === 'skills' || discover
  const empty =
    !(showTemplates && bots.length) &&
    !(showSkills && packages.length) &&
    !(showApps && apps.size) &&
    !(section === 'connected' && direct.length)
  const searching = filter.trim().length > 0
  const featuredCount = discover && !searching ? 3 : Number.POSITIVE_INFINITY

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[26px] font-semibold leading-9 tracking-[-0.035em]">
          {t('Marketplace')}
        </h1>
        <InputGroup className="flex h-9 w-full items-center gap-2 rounded-[10px] border border-line-control bg-surface-canvas px-3 text-[13px] @lg:w-72">
          <Search size={16} className="text-tertiary" />
          <InputGroupInput
            type="search"
            aria-label={t('Search Marketplace')}
            placeholder={
              section === 'installed' ? t('Search installed skills') : t('Search Marketplace')
            }
            value={filter}
            onChange={(event) => {
              setOffset(0)
              navigate(page, event.target.value, true)
            }}
          />
        </InputGroup>
      </div>
      <nav
        aria-label={t('Marketplace')}
        className="mb-6 flex shrink-0 gap-5 overflow-x-auto border-b border-line-control/70 scrollbar-thin"
      >
        {tabs.map(({ key, label, icon: Icon }) => (
          <Button
            key={key}
            variant="plain"
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => changeSection(key)}
            className={clsx(
              'flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-0.5 pb-3 pt-1 text-[13.5px] font-medium',
              tab === key
                ? 'border-accent-primary text-primary'
                : 'border-transparent text-secondary hover:text-primary',
            )}
          >
            <Icon size={16} strokeWidth={1.8} />
            {label}
          </Button>
        ))}
      </nav>
      {(tab === 'connectors' || tab === 'skills') && (
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <div className="mr-auto flex items-center gap-1">
            {([tab, tab === 'connectors' ? 'connected' : 'installed'] as const).map((key) => (
              <Button
                key={key}
                variant="plain"
                aria-pressed={key === section}
                onClick={() => changeSection(key)}
                className={clsx(
                  'rounded-lg px-3 py-1.5 text-[13px] font-medium',
                  section === key ? 'bg-state-selected' : 'text-secondary hover:bg-state-hover',
                )}
              >
                {key === 'connected'
                  ? t('Connected')
                  : key === 'installed'
                    ? t('Installed')
                    : t('Explore')}
              </Button>
            ))}
          </div>
          {section === 'connectors' && catalog && catalog.categories.length > 0 && (
            <AppSelect
              variant="toolbar"
              ariaLabel={t('Connector category')}
              className="max-w-44"
              value={category}
              onValueChange={(v) => {
                setCategory(v)
                setOffset(0)
              }}
              options={[
                { value: '', label: t('All categories') },
                ...catalog.categories.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          )}
          {tab === 'connectors' && (
            <Button size="sm" variant="secondary" onClick={() => changeSection('custom')}>
              <Plus size={14} />
              {t('Custom MCP')}
            </Button>
          )}
        </div>
      )}
      {section === 'installed' ? (
        <TeamSkillsView
          teamId={teamId}
          currentUserId={currentUserId}
          refreshKey={refreshKey}
          filter={filter}
          scope={page.scope ?? 'personal'}
          setScope={(scope) => navigate({ ...page, scope }, '', true)}
          onOpenAgentChat={onChat}
        />
      ) : (
        <div className="space-y-7">
          {showTemplates && bots.length > 0 && (
            <CatalogGroup
              title={discover ? t('Bot Templates') : undefined}
              onMore={!searching ? () => changeSection('templates') : undefined}
            >
              {bots.slice(0, featuredCount).map((bot) => (
                <TemplateCard
                  key={bot.slug}
                  bot={bot}
                  onOpen={() => navigate({ section: 'templates', item: bot.slug })}
                />
              ))}
            </CatalogGroup>
          )}
          {showApps && apps.size > 0 && (
            <CatalogGroup
              title={discover ? t('Connectors') : undefined}
              onMore={() => navigate({ section: 'connectors' }, filter)}
            >
              {[...apps.values()].slice(0, discover ? 6 : apps.size).map((app) => (
                <CatalogCard
                  key={app.slug}
                  item={app}
                  icon={<AppLogo app={app} />}
                  status={active.has(app.slug) ? t('Connected') : undefined}
                  onOpen={() => {
                    onChoose(app)
                    navigate({
                      section: section === 'connected' ? 'connected' : 'connectors',
                      item: app.slug,
                    })
                  }}
                />
              ))}
            </CatalogGroup>
          )}
          {showSkills && packages.length > 0 && (
            <CatalogGroup
              title={discover ? t('Skills') : undefined}
              onMore={!searching ? () => changeSection('skills') : undefined}
            >
              {packages.slice(0, featuredCount).map((skill) => (
                <CatalogCard
                  key={skill.slug}
                  item={skill}
                  icon={<SkillIcon skill={skill} />}
                  status={
                    installed.personal?.has(skill.slug) || installed.team?.has(skill.slug)
                      ? t('Installed')
                      : undefined
                  }
                  onOpen={() => navigate({ section: 'skills', item: skill.slug })}
                />
              ))}
            </CatalogGroup>
          )}
          {section === 'connected' && <Connections actions={actions} rows={direct} />}
          {showApps && loading && !showError ? (
            <p className="text-[13px] text-secondary" role="status">
              {t('Loading…')}
            </p>
          ) : (
            empty &&
            !showError && (
              <p className="py-10 text-center text-[13px] text-secondary">
                {section === 'connected' && !searching
                  ? t('No apps connected yet.')
                  : t('No results found.')}
              </p>
            )
          )}
          {section === 'connectors' && catalog && catalog.total > 48 && (
            <div className="flex items-center justify-end gap-3 text-[13px] text-secondary">
              <Button
                variant="secondary"
                size="sm"
                disabled={!offset}
                onClick={() => {
                  setOffset(offset - 1)
                  scrollToTop()
                }}
              >
                {t('Previous')}
              </Button>
              {offset + 1} / {Math.ceil(catalog.total / 48)}
              <Button
                variant="secondary"
                size="sm"
                disabled={(offset + 1) * 48 >= catalog.total}
                onClick={() => {
                  setOffset(offset + 1)
                  scrollToTop()
                }}
              >
                {t('Next')}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
