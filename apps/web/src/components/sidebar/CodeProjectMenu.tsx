import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { Check, Folder, Layers, Search } from '../code/icons'
import { useComputerLabel } from '../code/useComputerLabel'
import { Button } from '../ui/button'
import { InputGroupInput } from '../ui/input-group'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'

import { ProjectSettingsButton } from './project-actions'
import { ProjectMark } from './ProjectMark'
import { ProjectPicker } from './ProjectPicker'

import type { Project } from '../../lib/projectRegistry'
import type { KeyboardEvent, ReactElement, ReactNode } from 'react'

function navigateProjects(event: KeyboardEvent<HTMLElement>, input: HTMLInputElement | null) {
  if (event.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key))
    return
  const rows = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-project-option]'),
  )

  if (!rows.length) return
  const index = rows.findIndex((row) => row.contains(event.target as Node))
  const isFilter = event.target instanceof HTMLInputElement && event.target === input

  if (!isFilter && index === -1) return
  if (event.key === 'Enter') {
    if (isFilter) {
      event.preventDefault()
      rows[0]?.click()
    }

    return
  }
  event.preventDefault()
  const next = index + (event.key === 'ArrowDown' ? 1 : -1)

  const target = next < -1 ? rows.at(-1) : (rows[next] ?? input)

  target?.focus()
}

type ProjectMenuProps = {
  teamId: string
  projects: Project[]
  selected?: Project
  counts?: Map<string, number>
  onChoose: (project?: Project) => void
  groupByProject?: boolean
  onGroup?: () => void
  trigger: ReactElement
  label: string
  children?: ReactNode
  align?: 'start' | 'end' | 'center'
  showComputer?: boolean
}

export function CodeProjectMenu({
  teamId,
  projects,
  selected,
  counts,
  onChoose,
  groupByProject,
  onGroup,
  trigger,
  label,
  children,
  align,
  showComputer,
}: ProjectMenuProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const computer = useComputerLabel(teamId)
  const names = new Set<string>()
  const duplicates = new Set<string>()

  for (const { name } of projects) {
    if (names.has(name)) duplicates.add(name)
    names.add(name)
  }
  const term = query.trim().toLocaleLowerCase()
  const results = projects.filter(
    (p) =>
      !term ||
      [p.name, p.rootPath, computer(p.computer)].some((s) => s.toLocaleLowerCase().includes(term)),
  )
  const choose = (project?: Project) => {
    setOpen(false)
    onChoose(project)
  }
  const row =
    'flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] hover:bg-state-hover focus-visible:bg-state-hover'

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setQuery('')
      }}
    >
      <PopoverTrigger aria-label={label} render={trigger} />
      <PopoverContent
        align={align}
        className="w-[17.5rem]"
        initialFocus={input}
        onKeyDown={(event) => navigateProjects(event, input.current)}
      >
        <PopoverTitle className="sr-only">{label}</PopoverTitle>
        <div className="mb-1 flex h-9 shrink-0 items-center gap-2 border-b border-line-control px-2 text-tertiary">
          <Search className="size-4" />
          <InputGroupInput
            ref={input}
            value={query}
            placeholder={t('Search projects…')}
            aria-label={t('Search projects')}
            className="h-full text-primary placeholder:text-tertiary"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <ProjectPicker teamId={teamId} asRow />
        {counts && !term && (
          <Button variant="plain" data-project-option className={row} onClick={() => choose()}>
            <Layers className="size-4 text-tertiary" />
            {t('All projects')}
            {!selected && <Check className="ml-auto size-4" />}
          </Button>
        )}
        <div className="min-h-0 max-h-[min(42vh,21rem)] overflow-y-auto scrollbar-thin">
          {results.map((project) => {
            const duplicate = duplicates.has(project.name)
            const path = `${computer(project.computer)} · ${project.rootPath}`

            return (
              <div key={project.id} className="group/project flex min-w-0 items-center gap-0.5">
                <Button
                  variant="plain"
                  data-project-option
                  title={path}
                  aria-pressed={selected?.id === project.id}
                  className={`${row} flex-1 ${duplicate || showComputer ? 'min-h-12' : ''}`}
                  onClick={() => choose(project)}
                >
                  <ProjectMark project={project} />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate">
                      {project.name}
                      {project.archivedAt ? ` · ${t('Archived')}` : ''}
                    </span>
                    {showComputer && !duplicate ? (
                      <span className="truncate text-xs text-tertiary">
                        {computer(project.computer)}
                      </span>
                    ) : (
                      duplicate && (
                        <bdi dir="rtl" className="truncate text-left text-xs text-tertiary">
                          {path}
                        </bdi>
                      )
                    )}
                  </span>
                  {counts && (
                    <span className="text-xs tabular-nums text-tertiary">
                      {counts.get(project.id) ?? 0}
                    </span>
                  )}
                  {selected?.id === project.id && <Check className="size-4 shrink-0" />}
                </Button>
                <span className="flex opacity-0 group-hover/project:opacity-100 group-focus-within/project:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:none)]:opacity-100">
                  <ProjectSettingsButton project={project} teamId={teamId} />
                </span>
              </div>
            )
          })}
          {!results.length && (
            <p className="px-2 py-3 text-center text-xs text-tertiary">
              {term ? t('No matching projects') : t('No projects yet')}
            </p>
          )}
        </div>
        {children}
        {onGroup && (
          <div className="mt-1 border-t border-line-control pt-1">
            <Button
              variant="plain"
              className={`${row} w-full text-secondary`}
              aria-pressed={groupByProject}
              onClick={() => {
                setOpen(false)
                onGroup()
              }}
            >
              <Folder className="size-4" />
              {groupByProject ? t('Group by status') : t('Group by project')}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
