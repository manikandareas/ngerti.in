import { clsx } from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from '../../app/workspace/CornerSidebarToggle'
import { t } from '../../i18n'
import { ContextMenu } from '../ContextMenu'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'

import { siteLabel } from './browser/siteLabel'
import { SiteIcon } from './browser/BrowserTabs'
import { resourceIcons, tabLabel } from './codeResourceLabels'
import { ArrowLeft, Expand, Minimize2, PanelRight, X } from './icons'

import type { CodeTab, PanelState } from '../../app/workspace/code/codeTabs'
import type { ReactNode } from 'react'

type Props = {
  terminal?: ReactNode
  panel: PanelState
  dirty: Set<string>
  narrow: boolean
  corner: boolean
  canReopen: boolean
  update: (state: Partial<PanelState>) => void
  close: (ids: string[]) => void
  hide: () => void
  addMenu: ReactNode
  reopen: () => void
}
export function CodeTabStrip(props: Props) {
  const { panel, dirty, narrow, canReopen, update, close, hide, addMenu, reopen } = props
  const strip = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [menu, setMenu] = useState<{ id: string; x: number; y: number }>()
  const [drag, setDrag] = useState<string>()
  const { active, tabs } = panel
  const index = tabs.findIndex((tab) => tab.id === menu?.id)
  const current = tabs[index]
  const target = menu && selected.includes(menu.id) ? selected : current ? [current.id] : []
  const others = tabs.filter((tab) => !target.includes(tab.id))
  const openAt = (id: string, button: HTMLElement) => {
    const { left, bottom } = button.getBoundingClientRect()

    setMenu({ id, x: left, y: bottom })
  }
  const closeGroup = (ids: string[]) => {
    setMenu(undefined)
    setSelected([])
    close(ids)
  }
  const focus = (tab: CodeTab) => {
    update({ active: tab.id })
    setSelected([])
    setMenu(undefined)
  }

  useEffect(() => {
    const list = strip.current
    const tab = list?.querySelector('[aria-selected="true"]')?.parentElement

    if (!list || !tab) return
    // Keep the close button and unsaved indicator visible as the panel resizes.
    const observer = new ResizeObserver(() =>
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    )

    observer.observe(list)

    return () => observer.disconnect()
  }, [active, tabs.length])

  return (
    <div
      className={clsx(
        'titlebar-no-drag relative flex shrink-0 items-center gap-1 px-2 text-secondary',
        props.corner || narrow ? 'desk-titlebar-row' : 'h-11',
        props.corner && CORNER_TITLEBAR_CLASS,
      )}
    >
      {props.corner && <CornerSidebarToggle compact />}
      {narrow && <IconButton label={t('Back to chat')} icon={<ArrowLeft />} onClick={hide} />}
      <div
        ref={strip}
        role="tablist"
        aria-label={t('Workspace tabs')}
        className="flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-none"
      >
        {tabs.map((tab, i) => {
          const { id, resource } = tab
          const Icon = resourceIcons[resource.kind]
          const browser = resource.kind === 'browser'
          const host = browser ? siteLabel(tab.browserAddress) : undefined
          const name = host || tabLabel(tab)
          const isDirty = dirty.has(id)

          return (
            <div
              key={id}
              className={clsx(
                browser
                  ? 'browser-tab-trigger relative flex items-center text-xs'
                  : 'code-tab relative flex h-6 min-w-0 max-w-40 shrink-0 items-center rounded-md text-xs',
                id === active || selected.includes(id)
                  ? 'bg-state-hover text-main'
                  : 'hover:bg-state-hover',
              )}
              data-selected={(browser && (id === active || selected.includes(id))) || undefined}
              draggable
              onDragStart={(e) => {
                setDrag(id)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('application/x-ngertiin-code-tab', id)
              }}
              onDragEnd={() => setDrag(undefined)}
              onDragOver={(e) => {
                if (drag && drag !== id) e.preventDefault()
              }}
              onDrop={(e) => {
                const source = tabs.find((row) => row.id === drag)

                if (!source || source === tab) return
                e.preventDefault()
                const ordered = tabs.filter((row) => row !== source)

                ordered.splice(i, 0, source)
                update({ tabs: ordered })
                setDrag(undefined)
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                setMenu({ id, x: e.clientX, y: e.clientY })
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  close([id])
                }
              }}
            >
              <Button
                variant="plain"
                type="button"
                role="tab"
                tabIndex={id === active ? 0 : -1}
                aria-selected={id === active}
                title={resource.kind === 'file' ? resource.path : name}
                className={clsx(
                  browser
                    ? 'flex h-full min-w-0 flex-1 items-center justify-start gap-2 rounded-lg pl-2.5 pr-1'
                    : 'flex h-full min-w-0 flex-1 items-center gap-1 rounded-md pl-1.5 pr-2',
                  id === panel.preview && 'text-secondary',
                )}
                onDoubleClick={() => {
                  if (panel.preview === id) update({ preview: undefined })
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
                    e.preventDefault()
                    openAt(id, e.currentTarget)

                    return
                  }
                  if (e.key === 'Delete') {
                    e.preventDefault()
                    close([id])

                    return
                  }
                  const next =
                    e.key === 'ArrowRight'
                      ? (i + 1) % tabs.length
                      : e.key === 'ArrowLeft'
                        ? (i + tabs.length - 1) % tabs.length
                        : e.key === 'Home'
                          ? 0
                          : e.key === 'End'
                            ? tabs.length - 1
                            : -1

                  if (next < 0) return
                  e.preventDefault()
                  focus(tabs[next])
                  strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
                }}
                onClick={(e) => {
                  if (e.shiftKey) {
                    const start = tabs.findIndex((row) => row.id === active)

                    setSelected(
                      tabs.slice(Math.min(i, start), Math.max(i, start) + 1).map((row) => row.id),
                    )
                  } else if (e.metaKey || e.ctrlKey)
                    setSelected(
                      selected.includes(id)
                        ? selected.filter((row) => row !== id)
                        : [...selected, id],
                    )
                  else focus(tab)
                }}
              >
                <span className="code-tab-icon grid size-4 shrink-0 place-items-center">
                  {isDirty ? (
                    <span
                      className="size-1.5 rounded-full bg-current"
                      title={t('Unsaved changes')}
                    />
                  ) : browser ? (
                    <SiteIcon host={host} />
                  ) : (
                    <Icon size={13} />
                  )}
                </span>
                <span className="truncate">{name}</span>
              </Button>
              <Button
                variant="plain"
                type="button"
                aria-label={t('Close {name}', { name })}
                className={
                  browser
                    ? 'mr-1 grid size-5 shrink-0 place-items-center rounded-md text-secondary hover:bg-state-selected hover:text-main'
                    : 'code-tab-close absolute left-1 grid size-5 place-items-center rounded hover:bg-state-selected'
                }
                onClick={() => close([id])}
              >
                <X size={13} />
              </Button>
            </div>
          )
        })}
      </div>
      {addMenu}
      <div className="flex-1" />
      {!narrow && (
        <IconButton
          label={panel.maximized ? t('Restore') : t('Maximize')}
          icon={panel.maximized ? <Minimize2 /> : <Expand />}
          onClick={() => update({ maximized: !panel.maximized })}
        />
      )}
      {props.terminal}
      <IconButton
        label={t('Hide workspace')}
        aria-expanded
        className="bg-state-hover text-primary"
        icon={<PanelRight />}
        onClick={hide}
      />
      {menu && current && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(undefined)}
          items={[
            ...(current.id === panel.preview
              ? [
                  {
                    key: 'keep',
                    label: t('Keep open'),
                    onSelect: () => update({ preview: undefined }),
                  },
                ]
              : []),
            {
              key: 'close',
              label: target.length > 1 ? t('Close selected') : t('Close'),
              onSelect: () => closeGroup(target),
            },
            {
              key: 'others',
              label: t('Close others'),
              disabled: !others.length,
              onSelect: () => closeGroup(others.map((tab) => tab.id)),
            },
            {
              key: 'right',
              label: t('Close to the right'),
              disabled: index === tabs.length - 1,
              onSelect: () => closeGroup(tabs.slice(index + 1).map((tab) => tab.id)),
            },
            {
              key: 'all',
              label: t('Close all'),
              onSelect: () => closeGroup(tabs.map((tab) => tab.id)),
            },
            ...(canReopen
              ? [{ key: 'reopen', label: t('Reopen closed tab'), onSelect: reopen }]
              : []),
          ]}
        />
      )}
    </div>
  )
}
