import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { Bot, Compass, ListTodo, Search } from 'lucide-react'
import { useState } from 'react'

import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'
import { noteSearchSource } from '../session-search/searchSource'
import { CountBadge } from '../ui/count-badge'
import { Tooltip } from '../ui/tooltip'

import { SidebarToggleButton } from './nav-stack'
import { SidebarSectionList } from './sections-list'

import type { Section } from './types'
import type { LucideIcon } from 'lucide-react'
import type { ComponentProps } from 'react'

type ListProps = Omit<ComponentProps<typeof SidebarSectionList>, 'sections'>

const controlClass =
  'titlebar-no-drag relative flex size-9 shrink-0 items-center justify-center rounded-lg text-tertiary outline-none transition-colors hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus aria-pressed:bg-state-selected aria-pressed:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main'

function RailAction({
  icon: Icon,
  label,
  selected,
  count,
  onClick,
}: {
  icon: LucideIcon
  label: string
  selected?: boolean
  count?: number
  onClick: () => void
}) {
  return (
    <Tooltip
      content={label}
      side="right"
      trigger={
        <button
          type="button"
          aria-label={label}
          aria-pressed={selected}
          onClick={onClick}
          className={controlClass}
        />
      }
    >
      <Icon className="size-[18px]" strokeWidth={1.7} />
      {Boolean(count) && (
        <CountBadge
          size="sm"
          count={count ?? 0}
          className="absolute right-0 top-0 ring-2 ring-[rgb(var(--color-appBg))]"
        />
      )}
    </Tooltip>
  )
}

function RailGroup({
  icon: Icon,
  label,
  sections,
  listProps,
}: {
  icon: LucideIcon
  label: string
  sections: Section[]
  listProps: ListProps
}) {
  const [open, setOpen] = useState(false)
  const selected = sections.some((section) =>
    section.items.some((item) => item.active || item.key === listProps.active),
  )

  useSuspendTitlebarDrag(open)

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip
        side="right"
        content={label}
        disabled={open}
        trigger={
          <Popover.Trigger
            aria-label={label}
            className={clsx(controlClass, selected && 'bg-state-selected text-main')}
          />
        }
      >
        <Icon className="size-[18px]" strokeWidth={1.7} />
      </Tooltip>
      <Popover.Portal>
        <Popover.Positioner
          side="right"
          align="start"
          sideOffset={18}
          collisionPadding={8}
          className="z-[1000]"
        >
          <Popover.Popup
            className={(state) =>
              clsx(
                't-dropdown w-[264px] max-w-[var(--available-width)] max-h-[var(--available-height)] overflow-y-auto scrollbar-thin rounded-xl border border-line-control/60 bg-main p-2 shadow-lg outline-none',
                state.open && 'is-open',
                state.transitionStatus === 'ending' && 'is-closing',
              )
            }
            style={{ transformOrigin: 'left top' }}
          >
            <Popover.Title className="sr-only">{label}</Popover.Title>
            <SidebarSectionList
              {...listProps}
              compactRows
              sections={sections.map((section) => ({
                ...section,
                nonCollapsible: true,
                items: section.items.map((item) =>
                  item.onActivate && !item.project
                    ? {
                        ...item,
                        onActivate: (newTab) => {
                          setOpen(false)
                          item.onActivate?.(newTab)
                        },
                      }
                    : item,
                ),
              }))}
              isGroupCollapsed={(section) =>
                sections.some((group) => group.title === section.title)
                  ? false
                  : listProps.isGroupCollapsed(section)
              }
              onSelect={(key) => {
                listProps.onSelect(key)
                setOpen(false)
              }}
              onOpenKey={
                listProps.onOpenKey &&
                ((key, title, newTab) => {
                  listProps.onOpenKey?.(key, title, newTab)
                  setOpen(false)
                })
              }
            />
            {sections.every((section) => !section.loading && section.items.length === 0) && (
              <p className="px-2 py-4 text-center text-[12px] text-tertiary">
                {t('Nothing here yet')}
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function SidebarRail({
  sections,
  navigationSections,
  listProps,
  onToggle,
  onSearch,
}: {
  sections: Section[]
  navigationSections?: Section[]
  listProps: ListProps
  onToggle?: () => void
  onSearch?: () => void
}) {
  const bots = sections.filter((section) => section.title === 'Channels')
  const tasks = sections.filter(
    (section) => section.title === 'Tasks' || section.title === 'Projects',
  )

  return (
    <>
      {/* Keep the top row clear of the native macOS traffic lights. */}
      <div className="sidebar-rail-window-clearance titlebar-drag sheet-titlebar-row shrink-0" />
      <div className="sidebar-rail-toggle flex shrink-0 items-center justify-center pb-1">
        {onToggle && (
          <SidebarToggleButton
            collapsed
            onClick={onToggle}
            className="!size-9 [&_svg]:!size-[18px]"
          />
        )}
      </div>
      <nav
        aria-label={t('Workspace')}
        className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto scrollbar-none px-1 pb-2"
      >
        {onSearch && (
          <RailAction
            icon={Search}
            label={t('Search')}
            onClick={() => {
              noteSearchSource('button')
              onSearch()
            }}
          />
        )}
        <div className="my-1 h-px w-6 shrink-0 bg-line-control/60" />
        {sections[0]?.items
          .filter((item) => ['team.home', 'team.inbox', 'team.board'].includes(item.key))
          .map(
            (item) =>
              item.icon && (
                <RailAction
                  key={item.key}
                  icon={item.icon}
                  label={item.label}
                  selected={listProps.active === item.key}
                  count={item.badge}
                  onClick={() => listProps.onSelect(item.key)}
                />
              ),
          )}
        <RailGroup icon={Bot} label={t('Bots')} sections={bots} listProps={listProps} />
        <RailGroup icon={ListTodo} label={t('Tasks')} sections={tasks} listProps={listProps} />
        {navigationSections && (
          <RailGroup
            icon={Compass}
            label={t('Navigation')}
            sections={navigationSections}
            listProps={listProps}
          />
        )}
      </nav>
    </>
  )
}
