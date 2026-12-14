import { resourceIcons, resourceLabel } from '../../../components/code/codeResourceLabels'
import { MoreHorizontal, X, RotateCcw } from '../../../components/code/icons'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { Kbd } from '../../../components/ui/kbd'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../components/ui/menu'
import { t } from '../../../i18n'

import type { CodePanelController } from './usePanelNavigation'

export function CodeLauncher({
  view,
  navigation,
}: Pick<CodePanelController, 'view' | 'navigation'>) {
  const { panel, dismissLauncher, tools, closed } = view
  const { launch, reopen } = navigation
  const primary = ['browser', 'terminal', 'files', 'diff', 'pulls', 'links', 'device', 'chats']
  const common = primary.flatMap((kind) => tools.filter(([, resource]) => resource.kind === kind))
  const extra = tools.filter(([, resource]) => !primary.includes(resource.kind))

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
