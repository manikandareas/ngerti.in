import {
  Archive,
  ArchiveRestore,
  Folder,
  MoreHorizontal,
  Pin,
  PinOff,
  Settings2,
  Trash2,
} from 'lucide-react'

import { t } from '../../i18n'
import { unregisterProject } from '../../lib/projectRegistry'
import { ContextMenu } from '../ContextMenu'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTitle } from '../ui/popover'

import { iconButton } from './projectActionStyles.ts'
import { ProjectSettingsFields, ProjectMaintenance } from './ProjectSettingsFields'
import { opensRowMenu } from './row-menu'
import { useProjectSettings } from './useProjectSettings.ts'

/** Project metadata is updated with a revision check, so another client cannot be overwritten. */
export function ProjectSettingsButton(props: Parameters<typeof useProjectSettings>[0]) {
  const settings = useProjectSettings(props)
  const {
    teamId,
    project,
    open,
    setOpen,
    name,
    icon,
    defaultAgent,
    defaultModel,
    workspaceMode,
    cleanupDays,
    branchPrefix,
    repositoryFolders,
    actions,
    busy,
    mutate,
    save,
    formId,
    anchor,
    menu,
    setMenu,
    openMenu,
    openSettings,
    repoSettings,
  } = settings

  return (
    <>
      <Button
        variant="plain"
        ref={anchor}
        aria-haspopup="menu"
        // Kept expanded while settings are open, so the row keeps its anchor in view.
        aria-expanded={Boolean(menu) || open}
        aria-label={t('Project settings')}
        title={t('More actions')}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          openMenu(event.currentTarget)
        }}
        onKeyDown={(event) => {
          if (!opensRowMenu(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          openMenu(event.currentTarget)
        }}
        className={iconButton}
      >
        <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.8} />
      </Button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              key: 'pin',
              label: project.pinnedAt ? t('Unpin project') : t('Pin project'),
              icon: project.pinnedAt ? PinOff : Pin,
              onSelect: () => save({ pinned: !project.pinnedAt }),
            },
            {
              key: 'archive',
              label: project.archivedAt ? t('Restore project') : t('Archive project'),
              icon: project.archivedAt ? ArchiveRestore : Archive,
              onSelect: () => save({ archived: !project.archivedAt }),
            },
            {
              key: 'settings',
              label: t('Project settings'),
              icon: Settings2,
              onSelect: openSettings,
            },
            { key: 'separator', separator: true },
            {
              key: 'remove',
              label: t('Remove project'),
              icon: Trash2,
              destructive: true,
              confirm: t(
                'Removing a project keeps its tasks and files. Open the folder again to restore it.',
              ),
              onSelect: () => mutate(() => unregisterProject(teamId, project)),
            },
          ]}
        />
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverContent
          padded={false}
          anchor={anchor}
          side="right"
          align="start"
          sideOffset={8}
          className="w-[23rem]"
        >
          <header className="flex items-center gap-2.5 border-b border-line-control px-4 py-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-[15px]">
              {project.icon || <Folder className="size-4 text-tertiary" />}
            </span>
            <div className="min-w-0">
              <PopoverTitle className="truncate text-[14px] font-semibold text-main">
                {project.name}
              </PopoverTitle>
              <div
                className="truncate font-mono text-[11px] text-tertiary"
                title={project.rootPath}
              >
                {project.rootPath}
              </div>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <form
              id={formId}
              className="grid gap-3 p-4"
              onSubmit={(event) => {
                event.preventDefault()
                void save({
                  name,
                  icon: icon.trim() || null,
                  settings: {
                    ...project.settings,
                    defaultRuntimeId: defaultAgent || undefined,
                    defaultModel: defaultAgent && defaultModel ? defaultModel : undefined,
                    workspaceMode: repoSettings ? workspaceMode : 'root',
                    branchPrefix,
                    cleanupDays: cleanupDays ? Number(cleanupDays) : null,
                    actions,
                    repositoryFolders: repositoryFolders
                      .split('\n')
                      .map((path) => path.trim())
                      .filter(Boolean),
                  },
                })
              }}
            >
              <ProjectSettingsFields settings={settings} />
              <ProjectMaintenance settings={settings} />
            </form>
          </div>
          <footer className="flex justify-end gap-2 border-t border-line-control px-4 py-3">
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              type="submit"
              form={formId}
              disabled={
                busy ||
                !name.trim() ||
                actions.some((action) => !action.name.trim() || !action.command.trim())
              }
            >
              {t('Save')}
            </Button>
          </footer>
        </PopoverContent>
      </Popover>
    </>
  )
}
