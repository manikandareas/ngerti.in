import { memo } from 'react'
import { useStableCallback } from '../../hooks/useStableCallback'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { ChevronRight, Plus, X } from '../code/icons'
import { newCodeDraft } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import { ProjectSettingsButton } from './project-actions'
import type { CodeSidebarProps } from './useCodeTaskGroups'
import { useCodeTaskGroups } from './useCodeTaskGroups'
import { CodeTaskRow } from './CodeTaskRow'
import { CodeProjectFilter } from './CodeProjectFilter'
import { CodeDraftList } from './CodeDraftList'

export const CodeSidebar = memo(function CodeSidebar(input: CodeSidebarProps) {
  const { teamId, paneId, select } = input
  const groups = useCodeTaskGroups(input)
  // Events need the latest order and selection even when a row has not changed.
  const currentGroups = useStableCallback(() => groups)
  const {
    byKey,
    byId,
    sections,
    dragging,
    folded,
    labels,
    patch,
    names,
    selection,
    setSelection,
    selected,
    busy,
    change,
    ghost,
    rows,
    listRef,
    onPointerDownCapture,
    onDragStartCapture,
    onClickCapture,
    isError,
  } = groups
  const group = (name: string) => {
    const list = sections.get(name) ?? []
    const project = byId.get(name)

    if (!list.length && !project && (!dragging || name === 'Working')) return null
    const closed = folded.includes(name)

    return (
      <section key={name} data-code-section={name} className="mb-1">
        <div className="flex items-center gap-1 px-2">
          <button
            className="flex h-7 min-w-0 flex-1 items-center gap-1 text-xs font-medium text-tertiary hover:text-primary"
            type="button"
            aria-expanded={!closed}
            onClick={() =>
              patch({ folded: closed ? folded.filter((key) => key !== name) : [...folded, name] })
            }
          >
            <ChevronRight className={clsx('size-3', !closed && 'rotate-90')} />
            <span className="truncate">{project?.name ?? labels[name]}</span>
            <span className="tabular-nums">{list.length}</span>
          </button>
          {project && (
            <>
              <ProjectSettingsButton teamId={teamId} project={project} />
              {!project.archivedAt && (
                <IconButton
                  size="sm"
                  label={t('New task in {name}', { name: project.name })}
                  icon={<Plus />}
                  onClick={() => {
                    newCodeDraft(teamId, paneId, project.id)
                    select('team.agent')
                  }}
                />
              )}
            </>
          )}
        </div>
        {!closed &&
          list.map((item) => {
            const task = byKey.get(item.key)
            const project = item.projectId ? byId.get(item.projectId) : undefined

            return (
              <CodeTaskRow
                key={item.key}
                item={item}
                task={task}
                project={project}
                computer={project && groups.computerLabel(project.computer)}
                facts={groups.details(task)}
                shelf={groups.shelfFor(item)}
                now={groups.now}
                pressed={selection.length ? selection.includes(item.key) : undefined}
                currentGroups={currentGroups}
              />
            )
          })}
      </section>
    )
  }
  const owned = selected.every((item) => byKey.get(item.key)?.isOwner)

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && selection.length) {
          e.stopPropagation()
          setSelection([])
        }
      }}
    >
      <CodeProjectFilter groups={groups} />
      {selected.length > 0 && (
        <div className="mx-2 mb-1 flex flex-wrap items-center gap-2 rounded-lg bg-state-selected p-2 text-xs text-secondary">
          {selected.length} {t('selected')}
          {owned && (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  void change(selected, {
                    pinned: !selected.every((item) => item.projectOrganization?.pinned),
                  })
                }
              >
                {selected.every((item) => item.projectOrganization?.pinned) ? t('Unpin') : t('Pin')}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void change(selected, {
                    snoozedUntil: new Date(Date.now() + 3600000).toISOString(),
                  })
                }
              >
                {t('Snooze 1h')}
              </button>
              <button disabled={busy} onClick={() => void change(selected, { snoozedUntil: null })}>
                {t('Wake')}
              </button>
            </>
          )}
          <IconButton
            size="sm"
            label={t('Clear selection')}
            icon={<X />}
            onClick={() => setSelection([])}
          />
        </div>
      )}
      {dragging &&
        createPortal(
          <div
            ref={ghost}
            className="pointer-events-none fixed left-0 top-0 z-[9999] max-w-52 truncate rounded-lg bg-surface-raised px-3 py-2 text-sm text-main shadow-lg"
          >
            {rows.find((row) => row.key === dragging)?.label}
          </div>,
          document.body,
        )}
      <nav
        ref={listRef}
        onPointerDownCapture={onPointerDownCapture}
        onDragStartCapture={onDragStartCapture}
        onClickCapture={onClickCapture}
        className="workspace-flat-sidebar flex select-none min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-2 pb-2 scrollbar-thin scrollbar-overlay"
      >
        <CodeDraftList groups={groups} />
        {isError && <p className="p-2 text-xs text-secondary">{t('Could not load projects')}</p>}
        {names.slice(0, -3).map(group)}
        <div className="mt-auto">{names.slice(-3).map(group)}</div>
      </nav>
    </div>
  )
})
