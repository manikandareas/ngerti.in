import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu'
import { Folder, Layers, Search, X } from '../code/icons'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import { Kbd } from '../ui/kbd'
import { AddProjectButton, ProjectSettingsButton } from './project-actions'
import { ProjectMark } from './ProjectMark'
import type { TaskGroups } from './useCodeTaskGroups'

export function CodeProjectFilter({ groups }: { groups: TaskGroups }) {
  const { teamId, search } = groups.input
  const { state, filter, setSelection, patch, projects, computerLabel, counts, duplicateNames } =
    groups

  return (
    <>
      {' '}
      <div className="flex items-center gap-1 px-2 pb-1">
        <button
          type="button"
          onClick={search}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-[13px] text-tertiary hover:bg-[var(--sidebar-overlay-hover)]"
        >
          <Search className="size-3.5" />
          {t('Search')}
          <Kbd combo="mod+k" className="ml-auto" />
        </button>
        <Menu>
          <MenuTrigger
            aria-label={t('Filter by project')}
            title={filter?.name ?? t('Filter by project')}
            className="flex size-8 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--sidebar-overlay-hover)]"
          >
            {filter ? (
              <ProjectMark project={filter} />
            ) : (
              <Layers className="size-3.5 text-tertiary" strokeWidth={1.8} />
            )}
          </MenuTrigger>
          <MenuContent side="bottom" align="end" className="w-[244px]">
            <MenuGroup>
              <MenuGroupLabel>{t('Projects')}</MenuGroupLabel>
              <MenuItem
                icon={<Layers className="size-3.5" />}
                selected={!filter}
                onClick={() => {
                  setSelection([])
                  patch({ filter: undefined })
                }}
              >
                {t('All projects')}
              </MenuItem>
              <div className="max-h-[min(50vh,320px)] overflow-y-auto scrollbar-thin">
                {projects.map((project) => (
                  <MenuItem
                    key={project.id}
                    icon={<ProjectMark project={project} />}
                    selected={filter?.id === project.id}
                    title={computerLabel(project.computer) + ' · ' + project.rootPath}
                    hint={<span className="tabular-nums">{counts.get(project.id) ?? 0}</span>}
                    onClick={() => {
                      setSelection([])
                      patch({ filter: project.id })
                    }}
                  >
                    <span className="grid min-w-0">
                      <span className="truncate">
                        {project.name}
                        {project.archivedAt ? ' · ' + t('Archived') : ''}
                      </span>
                      {duplicateNames.has(project.name) && (
                        <span dir="rtl" className="truncate text-left text-[11px] text-tertiary">
                          <bdi>{computerLabel(project.computer) + ' · ' + project.rootPath}</bdi>
                        </span>
                      )}
                    </span>
                  </MenuItem>
                ))}
              </div>
            </MenuGroup>
            <MenuSeparator />
            <MenuItem
              icon={<Folder className="size-3.5" />}
              selected={state.grouped}
              onClick={() => patch({ grouped: !state.grouped })}
            >
              {state.grouped ? t('Group by status') : t('Group by project')}
            </MenuItem>
          </MenuContent>
        </Menu>
        <AddProjectButton teamId={teamId} />
      </div>
      {filter && (
        <div className="mx-3 mb-1 flex items-center gap-1.5 text-xs text-secondary">
          <span className="min-w-0 flex-1 truncate" title={filter.rootPath}>
            {filter.name}
          </span>
          <ProjectSettingsButton teamId={teamId} project={filter} />
          <IconButton
            label={t('Clear filter')}
            size="sm"
            icon={<X />}
            onClick={() => {
              setSelection([])
              patch({ filter: undefined })
            }}
          />
        </div>
      )}
    </>
  )
}
