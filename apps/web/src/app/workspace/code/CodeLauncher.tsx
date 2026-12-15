import { useState } from 'react'

import { resourceIcons, resourceLabel } from '../../../components/code/codeResourceLabels'
import { MoreHorizontal, X, RotateCcw, Plus } from '../../../components/code/icons'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { Kbd } from '../../../components/ui/kbd'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuSeparator,
} from '../../../components/ui/menu'
import { t } from '../../../i18n'

import type { CodePanelController } from './usePanelNavigation'

type LauncherProps = Pick<CodePanelController, 'view' | 'navigation'>
const primary = ['browser', 'terminal', 'files', 'diff', 'pulls', 'links', 'device', 'chats']

function panelTools(tools: LauncherProps['view']['tools']) {
  const common = primary.flatMap((kind) => tools.filter(([, resource]) => resource.kind === kind))
  const extra = tools.filter(([, resource]) => !primary.includes(resource.kind))

  return { common, extra }
}

// The plus menu leaves the current tab mounted while a new tool is chosen.
export function CodePanelMenu({ view, navigation }: LauncherProps) {
  const [open, setOpen] = useState(false)
  const { common, extra } = panelTools(view.tools)
  const item = ([key, resource]: LauncherProps['view']['tools'][number]) => {
    const Icon = resourceIcons[resource.kind]
    const label = resourceLabel(resource)

    if (resource.kind === 'browser')
      return (
        <MenuSubmenu key={key}>
          <MenuSubmenuTrigger
            icon={<Icon />}
            onClick={() => {
              setOpen(false)
              navigation.launch(resource)
            }}
          >
            <span className="flex items-center justify-between">
              {label}
              <span className="text-xs text-tertiary">{key}</span>
            </span>
          </MenuSubmenuTrigger>
          <MenuContent side="right">
            <MenuItem onClick={() => navigation.launch(resource)}>{t('Private tab')}</MenuItem>
            <MenuItem onClick={() => navigation.launch({ ...resource, profile: 'task' })}>
              {t('Task profile')}
            </MenuItem>
          </MenuContent>
        </MenuSubmenu>
      )

    return (
      <MenuItem key={key} icon={<Icon />} hint={key} onClick={() => navigation.launch(resource)}>
        {label}
      </MenuItem>
    )
  }

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        aria-label={t('Open a tool')}
        title={t('Open a tool')}
        className="grid size-6 shrink-0 place-items-center rounded-md text-secondary hover:bg-state-hover aria-expanded:bg-state-hover"
      >
        <Plus size={15} />
      </MenuTrigger>
      <MenuContent
        sideOffset={5}
        className="w-44"
        finalFocus={false}
        onKeyDownCapture={(event) => {
          if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey)
            return
          const key = (event.shiftKey ? '⇧' : '') + event.key.toUpperCase()
          const match = view.tools.find(([letter]) => letter === key)

          if (!match) return
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
          navigation.launch(match[1])
        }}
      >
        {common.map(item)}
        {extra.length > 0 && (
          <MenuSubmenu>
            <MenuSubmenuTrigger icon={<MoreHorizontal />}>{t('More tools')}</MenuSubmenuTrigger>
            <MenuContent side="right" className="w-60">
              {extra.map(item)}
            </MenuContent>
          </MenuSubmenu>
        )}
        {view.closed.length > 0 && (
          <>
            <MenuSeparator />
            <MenuItem icon={<RotateCcw />} onClick={navigation.reopen}>
              {t('Reopen closed tab')}
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}

export function CodeLauncher({ view, navigation }: LauncherProps) {
  const { panel, dismissLauncher, tools, closed } = view
  const { launch, reopen } = navigation
  const { common, extra } = panelTools(tools)

  return (
    <div
      data-code-launcher
      className="m-auto w-full max-w-[22rem] overflow-y-auto px-4 py-5 scrollbar-thin"
    >
      <div className="relative mb-3 flex h-6 items-center justify-center text-sm font-medium text-primary">
        <h3>{t('Open a surface')}</h3>
        {panel.tabs.length > 0 && (
          <IconButton
            className="absolute right-0"
            label={t('Back to tabs')}
            size="sm"
            icon={<X />}
            onClick={dismissLauncher}
          />
        )}
      </div>
      {common.map(([shortcut, resource], i) => {
        const Icon = resourceIcons[resource.kind]

        return (
          <Button
            variant="plain"
            autoFocus={!i}
            key={resource.kind}
            type="button"
            className="flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-primary hover:bg-state-hover focus-visible:bg-state-selected"
            onClick={() => launch(resource)}
          >
            <Icon className="size-4" />
            <span className="mr-auto">{resourceLabel(resource)}</span>
            <Kbd
              combo={shortcut}
              className="size-5 justify-center border-0 bg-state-hover text-xs"
            />
          </Button>
        )
      })}
      {Boolean(extra.length) && (
        <Menu>
          <MenuTrigger className="mt-1 flex h-[34px] w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm text-secondary hover:bg-state-hover">
            <MoreHorizontal />
            {t('More tools')}
          </MenuTrigger>
          <MenuContent className="w-64" align="start">
            {extra.map(([key, resource]) => {
              const Icon = resourceIcons[resource.kind]

              return (
                <MenuItem key={key} icon={<Icon />} onClick={() => launch(resource)}>
                  <span className="mr-auto">{resourceLabel(resource)}</span>
                  <Kbd combo={key === '⇧F' ? 'shift+f' : key} />
                </MenuItem>
              )
            })}
          </MenuContent>
        </Menu>
      )}
      {closed.length > 0 && (
        <Button
          variant="plain"
          type="button"
          className="mt-3 flex items-center gap-2 px-2 py-2 text-xs text-secondary"
          onClick={reopen}
        >
          <RotateCcw size={14} />
          {t('Reopen closed tab')}
        </Button>
      )}
    </div>
  )
}
