import { SlidersHorizontal } from '../../components/code/icons'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { skills, templates } from './catalogContent'
import { CatalogHeader } from './CatalogHeader'
import { CatalogManage } from './CatalogManage'
import { AppLogo, CatalogCard, CatalogGroup, SkillIcon, TemplateCard } from './CatalogPicker'
import { categoryLabel, matches } from './marketplace'

import type { AppEntry, Catalog, Connection } from './marketplace'
import type { MarketplacePage, TeamHomeViewProps } from './team-home-props'
import type { useInstalledSkills } from './useCatalog'

type Props = Pick<TeamHomeViewProps, 'team' | 'onChat' | 'filter' | 'page' | 'navigate'> & {
  apps: AppEntry[]
  connected: AppEntry[]
  active: Set<string>
  direct: Connection[]
  canConnect: boolean
  skillStore: ReturnType<typeof useInstalledSkills>
  catalog?: Catalog
  loading: boolean
  showError: boolean
  category: string
  setCategory: (value: string) => void
  offset: number
  setOffset: (page: number) => void
  onChoose: (entry: AppEntry) => void
  refreshing: boolean
  onRefresh: () => void
  scrollToTop: () => void
}

export function CatalogBrowse(props: Props) {
  const {
    page,
    filter,
    navigate,
    apps,
    connected,
    active,
    direct,
    canConnect,
    skillStore,
    catalog,
    loading,
    showError,
    category,
    setCategory,
    offset,
    setOffset,
    onChoose,
    onRefresh,
    scrollToTop,
  } = props
  const { section } = page
  const discover = section === 'discover'
  const managing = section === 'connected' || section === 'installed' || section === 'mcps'
  const changeSection = (next: MarketplacePage['section'], query = '') => {
    setOffset(0)
    setCategory('')
    navigate({ section: next }, query)
  }
  const onApp = (entry: AppEntry) => {
    onChoose(entry)
    navigate({ section: managing ? 'connected' : 'connectors', item: entry.slug })
  }
  const { installed, manifests } = skillStore
  const skillCount =
    installed.personal && installed.team ? installed.personal.size + installed.team.size : undefined
  const counts = managing
    ? {
        connected: loading ? undefined : connected.length,
        mcps: loading ? undefined : direct.length,
        installed: skillCount,
      }
    : undefined
  const header = (
    <CatalogHeader
      section={section}
      counts={counts}
      onSection={changeSection}
      canConnect={canConnect}
      filter={filter}
      onFilter={(value) => {
        setOffset(0)
        navigate(page, value, true)
      }}
      onRefresh={onRefresh}
      refreshing={props.refreshing}
      onImport={() =>
        props.onChat(
          t(
            'Review the skill in the attached ZIP or GitHub link, explain what it does, and ask for my approval before installing it.',
          ),
          { send: false },
        )
      }
    >
      {section === 'connectors' && catalog && catalog.categories.length > 0 && (
        <AppSelect
          variant="toolbar"
          icon={<SlidersHorizontal size={15} />}
          ariaLabel={t('Connector category')}
          className="max-w-40 border-l border-line-control pl-2"
          value={category}
          onValueChange={(v) => {
            setCategory(v)
            setOffset(0)
          }}
          options={[
            { value: '', label: categoryLabel(t('All categories')) },
            ...catalog.categories.map((c) => ({ value: c.id, label: categoryLabel(c.name) })),
          ]}
        />
      )}
    </CatalogHeader>
  )

  if (managing)
    return (
      <>
        {header}
        {!showError && <CatalogManage {...props} apps={connected} onApp={onApp} />}
      </>
    )

  const searching = Boolean(filter.trim())
  const bots =
    discover || section === 'templates' ? templates.filter((bot) => matches(bot, filter)) : []
  const packages =
    discover || section === 'skills' ? skills.filter((skill) => matches(skill, filter)) : []
  const groups =
    section === 'skills' || (discover && searching)
      ? (['personal', 'team'] as const).map((scope) => ({
          scope,
          rows:
            manifests[scope]?.skills.filter((row) =>
              matches(
                { name: row.displayName, slug: row.name, summary: row.description ?? '' },
                filter,
              ),
            ) ?? [],
        }))
      : []
  const showApps = discover || section === 'connectors'
  const more = (next: MarketplacePage['section']) =>
    discover ? () => changeSection(next, filter) : undefined
  const empty =
    !bots.length &&
    !packages.length &&
    !groups.some((group) => group.rows.length) &&
    !(showApps && apps.length)

  return (
    <>
      {header}
      <div className="space-y-8">
        {showApps && (apps.length > 0 || loading) && (
          <CatalogGroup title={t('Connectors')} onMore={more('connectors')}>
            {loading && !catalog && !showError
              ? Array.from({ length: 6 }, (_, index) => (
                  <div
                    key={index}
                    aria-hidden
                    className="flex h-[62px] items-center gap-3 px-2 motion-safe:animate-pulse"
                  >
                    <span className="size-9 rounded-[10px] bg-state-selected" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-1/3 rounded bg-state-selected" />
                      <div className="h-3 w-3/4 rounded bg-state-hover" />
                    </div>
                  </div>
                ))
              : apps
                  .slice(0, discover ? 6 : apps.length)
                  .map((entry) => (
                    <CatalogCard
                      key={entry.slug}
                      item={entry}
                      icon={<AppLogo app={entry} />}
                      status={active.has(entry.slug) ? t('Connected') : undefined}
                      onOpen={() => onApp(entry)}
                    />
                  ))}
          </CatalogGroup>
        )}
        {packages.length > 0 && (
          <CatalogGroup title={discover ? t('Skills') : t('By Ngertiin')} onMore={more('skills')}>
            {packages.map((skill) => (
              <CatalogCard
                key={skill.slug}
                item={skill}
                icon={<SkillIcon />}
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
        {groups.map(
          ({ scope, rows }) =>
            rows.length > 0 && (
              <CatalogGroup
                key={scope}
                title={scope === 'personal' ? t('Personal') : t('Workspace')}
                onMore={() => navigate({ section: 'installed', scope }, filter)}
              >
                {rows.slice(0, searching ? 48 : 6).map((row) => (
                  <CatalogCard
                    key={row.name}
                    item={{ name: row.displayName, summary: row.description ?? row.name }}
                    icon={<SkillIcon />}
                    status={t('Installed')}
                    onOpen={() => navigate({ section: 'installed', scope, item: row.name })}
                  />
                ))}
              </CatalogGroup>
            ),
        )}
        {bots.length > 0 && (
          <CatalogGroup title={t('Bot Templates')} onMore={more('templates')}>
            {bots.map((bot) => (
              <TemplateCard
                key={bot.slug}
                bot={bot}
                onOpen={() => navigate({ section: 'templates', item: bot.slug })}
              />
            ))}
          </CatalogGroup>
        )}
        {empty && !showError && !loading && (
          <p className="py-10 text-center text-[13px] text-secondary">{t('No results found.')}</p>
        )}
        {section === 'connectors' && catalog && catalog.total > 48 && (
          <div className="flex items-center justify-end gap-3 text-[13px] tabular-nums text-secondary">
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
    </>
  )
}
