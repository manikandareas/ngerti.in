import { useState } from 'react'

import { Plus, Wrench } from '../../components/code/icons'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'
import { canEditSkills } from '../skills/skillsShared'

import { AppLogo, ManageRow, SkillIcon } from './CatalogPicker'
import { matches } from './marketplace'
import { ScopePicker } from './ScopePicker'

import type { AppEntry, Connection } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'
import type { useInstalledSkills } from './useCatalog'
import type { SkillScope, TeamSkillSummary } from '../../api'

type Props = Pick<TeamHomeViewProps, 'team' | 'navigate' | 'page' | 'filter' | 'onChat'> & {
  apps: AppEntry[]
  active: Set<string>
  direct: Connection[]
  skillStore: ReturnType<typeof useInstalledSkills>
  loading: boolean
  canConnect: boolean
  onApp: (app: AppEntry) => void
}

function SkillGroup({
  rows,
  scope,
  team,
  navigate,
  skillStore,
  filter,
  onChat,
}: Pick<Props, 'team' | 'navigate' | 'skillStore' | 'filter' | 'onChat'> & {
  rows: TeamSkillSummary[]
  scope: SkillScope
}) {
  const [limit, setLimit] = useState(60)
  const editable = scope === 'personal' || canEditSkills(team.role)
  const error = skillStore.errors[scope]
  const manifest = skillStore.manifests[scope]

  return (
    <section>
      <h2 className="mb-2 text-[15px] font-semibold tracking-[-0.015em]">
        {scope === 'personal' ? t('Personal') : t('Workspace')}
      </h2>
      {error && (
        <p role="alert" className="text-[13px] text-status-warning">
          {error}{' '}
          <Button size="sm" variant="ghost" onClick={() => void skillStore.reload()}>
            {t('Retry')}
          </Button>
        </p>
      )}
      {manifest?.truncated && (
        <p className="py-2 text-xs text-status-warning">
          {t('Only part of this skill library could be loaded.')}
        </p>
      )}
      {!manifest && !error && <p role="status">{t('Loading…')}</p>}
      {manifest && !rows.length && (
        <div className="flex flex-wrap items-center gap-2 py-4 text-[13px] text-secondary">
          {filter.trim() ? t('No skills match your search.') : t('No skills installed yet.')}
          {scope === 'team' && editable && !filter.trim() && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onChat(
                  'Help me create a team skill. Ask me which workflow it should teach first.',
                  { send: false },
                )
              }
            >
              {t('Create a skill for me')}
            </Button>
          )}
        </div>
      )}
      <div className="-mx-2 divide-y divide-line-control/55">
        {rows.slice(0, limit).map((row) => {
          const shadowed = scope === 'personal' && skillStore.installed.team?.has(row.name)

          return (
            <ManageRow
              key={row.name}
              icon={<SkillIcon />}
              name={row.displayName}
              summary={row.description ?? t('No description')}
              note={
                !row.hasSkillMd || shadowed ? (
                  <span className="text-status-warning">
                    {!row.hasSkillMd ? t('No SKILL.md') : t('team skill used instead')}
                  </span>
                ) : (
                  <span className="hidden tabular-nums @[480px]:inline">
                    {row.fileCount === 1
                      ? t('1 file')
                      : t('{count} files', { count: row.fileCount })}{' '}
                    · {formatBytes(row.totalBytes)}
                  </span>
                )
              }
              onOpen={() => navigate({ section: 'installed', item: row.name, scope })}
            />
          )
        })}
      </div>
      {rows.length > limit && (
        <Button size="sm" variant="ghost" onClick={() => setLimit(limit + 60)}>
          {t('Show more')}
        </Button>
      )}
    </section>
  )
}

function InstalledSkills(props: Props) {
  const { skillStore, filter, page, navigate } = props
  const [order, setOrder] = useState('name')
  const selected = page.scope
  const scopes: SkillScope[] = selected ? [selected] : ['personal', 'team']
  const select = (scope?: SkillScope) => navigate({ section: 'installed', scope }, filter, true)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <ScopePicker
          label={t('Skill scope')}
          value={selected ?? 'all'}
          onChange={select}
          onAll={() => select()}
        />
        <AppSelect
          variant="toolbar"
          value={order}
          className="mr-auto"
          ariaLabel={t('Sort by')}
          onValueChange={setOrder}
          options={[
            { value: 'name', label: t('Name') },
            { value: 'modified', label: t('Last modified') },
            { value: 'size', label: t('Size') },
            { value: 'files', label: t('Files') },
            { value: 'revision', label: t('Revision') },
          ]}
        />
      </div>
      {scopes.map((scope) => {
        const rows = (skillStore.manifests[scope]?.skills ?? []).filter((row) =>
          matches(
            { slug: row.name, name: row.displayName, summary: row.description ?? '' },
            filter,
          ),
        )

        if (order === 'name') rows.sort((a, b) => a.displayName.localeCompare(b.displayName))
        if (order === 'modified')
          rows.sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''))
        if (order === 'size') rows.sort((a, b) => b.totalBytes - a.totalBytes)
        if (order === 'files') rows.sort((a, b) => b.fileCount - a.fileCount)
        if (order === 'revision')
          rows.sort((a, b) => (b.metadata?.revision ?? 0) - (a.metadata?.revision ?? 0))

        return <SkillGroup key={scope} {...props} rows={rows} scope={scope} />
      })}
    </div>
  )
}

export function CatalogManage(props: Props) {
  const { page, apps, direct, filter, active, navigate, onApp, loading, canConnect } = props

  if (page.section === 'installed') return <InstalledSkills {...props} />
  const mcp = page.section === 'mcps'
  const servers = direct.filter((row) =>
    row.label.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const connectors = apps.filter((app) => matches(app, filter))

  if (loading)
    return (
      <p role="status" className="text-secondary">
        {t('Loading…')}
      </p>
    )
  const empty = mcp ? t('No MCP servers connected yet.') : t('No apps connected yet.')

  if (!(mcp ? servers : connectors).length)
    return (
      <div className="space-y-4 py-12 text-center text-[13px] text-secondary">
        <p>{filter.trim() ? t('No results found.') : empty}</p>
        {mcp && canConnect && (
          <Button size="sm" variant="secondary" onClick={() => navigate({ section: 'custom' })}>
            <Plus />
            {t('Add MCP server')}
          </Button>
        )}
      </div>
    )

  return (
    <div className="-mx-2 divide-y divide-line-control/55">
      {mcp
        ? servers.map((row) => (
            <ManageRow
              key={row.id}
              icon={
                <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-sunken">
                  <Wrench size={19} />
                </span>
              }
              name={row.label}
              summary={row.scope === 'personal' ? t('Personal') : t('Workspace')}
              note={row.status === 'active' ? t('Connected') : t('Awaiting authorization')}
              onOpen={() => navigate({ section: 'mcps', item: row.id })}
            />
          ))
        : connectors.map((app) => (
            <ManageRow
              key={app.slug}
              icon={<AppLogo app={app} />}
              name={app.name}
              summary={app.summary}
              note={active.has(app.slug) ? t('Connected') : t('Awaiting authorization')}
              onOpen={() => onApp(app)}
            />
          ))}
    </div>
  )
}
