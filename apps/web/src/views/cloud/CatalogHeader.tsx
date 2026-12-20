import clsx from 'clsx'

import {
  ArrowUpRight,
  ChevronDown,
  CloudUpload,
  Layers,
  Link,
  Plus,
  RefreshCw,
  Search,
  Wrench,
} from '../../components/code/icons'
import { Button } from '../../components/ui/button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { MarketplacePage } from './team-home-props'
import type { ReactNode } from 'react'

const directory = [
  { key: 'discover', label: t('Discover'), search: t('Search Marketplace') },
  { key: 'connectors', label: t('Connectors'), search: t('Search connectors') },
  { key: 'skills', label: t('Skills'), search: t('Search skills') },
  { key: 'templates', label: t('Bot Templates'), search: t('Search Bot Templates') },
] as const
const manage = [
  { key: 'connected', label: t('Connectors'), search: t('Search connectors') },
  { key: 'mcps', label: t('MCPs'), search: t('Search MCP servers') },
  { key: 'installed', label: t('Skills'), search: t('Search installed skills') },
] as const

type Section = MarketplacePage['section']
type Props = {
  section: Section
  counts?: Record<(typeof manage)[number]['key'], number | undefined>
  filter: string
  onFilter: (value: string) => void
  onSection: (value: Section) => void
  refreshing: boolean
  onRefresh: () => void
  onImport: () => void
  canConnect: boolean
  children?: ReactNode
}

export function CatalogHeader({
  section,
  counts,
  filter,
  onFilter,
  onSection,
  refreshing,
  onRefresh,
  onImport,
  canConnect,
  children,
}: Props) {
  const tabs = counts ? manage : directory
  const placeholder = tabs.find((tab) => tab.key === section)?.search ?? t('Search Marketplace')
  const search = (
    <InputGroup
      className={clsx(
        'flex h-8 min-w-0 items-center gap-2 border border-line-control px-3 text-[13px]',
        counts
          ? 'w-full rounded-[10px] bg-surface-sunken @[590px]:w-56'
          : 'order-last w-full rounded-full @[560px]:order-none @[560px]:w-60',
      )}
    >
      <Search size={15} className="shrink-0 text-tertiary" />
      <InputGroupInput
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        className="placeholder:text-tertiary"
        value={filter}
        onChange={(event) => onFilter(event.target.value)}
      />
    </InputGroup>
  )

  return (
    <header className="mb-6 space-y-4 @[560px]:mb-8 @[560px]:space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h1 className="text-[24px] font-semibold leading-8 tracking-[-0.035em]">
            {counts ? t('Manage') : t('Marketplace')}
          </h1>
        </div>
        {counts ? (
          <Button size="sm" variant="secondary" onClick={() => onSection('discover')}>
            {t('Browse directory')}
          </Button>
        ) : (
          search
        )}
        <Button
          size="sm"
          variant="ghost"
          className="w-8 px-0"
          aria-label={t('Refresh')}
          title={t('Refresh')}
          disabled={refreshing}
          onClick={onRefresh}
        >
          <RefreshCw size={16} className={refreshing ? 'motion-safe:animate-spin' : ''} />
        </Button>
        <Menu>
          <MenuTrigger render={<Button size="sm" className="[&[data-slot]]:rounded-full" />}>
            {t('Add')}
            <ChevronDown size={14} />
          </MenuTrigger>
          <MenuContent align="end">
            <MenuItem icon={<Link />} onClick={() => onSection('connectors')}>
              {t('Connector')}
            </MenuItem>
            <MenuItem icon={<Wrench />} disabled={!canConnect} onClick={() => onSection('custom')}>
              {t('Custom MCP')}
            </MenuItem>
            <MenuItem icon={<Layers />} onClick={() => onSection('skills')}>
              {t('Skill')}
            </MenuItem>
            <MenuItem icon={<CloudUpload />} onClick={onImport}>
              {t('Import skills')}
            </MenuItem>
            <MenuItem icon={<Plus />} onClick={() => onSection('templates')}>
              {t('Bot from template')}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <nav
          aria-label={counts ? t('Manage') : t('Marketplace')}
          className="flex flex-wrap items-center gap-0.5 @[490px]:gap-1"
        >
          {tabs.map(({ key, label }) => (
            <Button
              key={key}
              variant="plain"
              aria-current={section === key ? 'page' : undefined}
              onClick={() => onSection(key)}
              className={clsx(
                'flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium',
                counts
                  ? 'rounded-lg px-2.5 py-1.5'
                  : 'rounded-full px-2 py-2 @[490px]:px-3 @[640px]:px-4',
                section === key
                  ? 'bg-state-selected text-primary'
                  : 'text-secondary hover:bg-state-hover hover:text-primary',
              )}
            >
              {label}
              {counts && key in counts && (
                <span className="font-normal tabular-nums text-tertiary">
                  {counts[key as keyof typeof counts] ?? '–'}
                </span>
              )}
            </Button>
          ))}
        </nav>
        {counts ? (
          search
        ) : (
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="px-1 @[560px]:px-2"
              onClick={() => onSection(section === 'skills' ? 'installed' : 'connected')}
            >
              {t('Manage')}
              <ArrowUpRight size={15} />
            </Button>
            {children}
          </div>
        )}
      </div>
    </header>
  )
}
