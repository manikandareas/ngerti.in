import clsx from 'clsx'
import { memo } from 'react'

import { taskFileTargets } from '../../app/workspace/code/taskDrop'
import { t } from '../../i18n'
import { dataTransferHasFiles } from '../agent/panel/attachmentDrag'
import { dropAttachmentPaths } from '../agent/panel/composerTransfer'
import { AgentProviderIcon } from '../agent/panel/icons'
import {
  AlarmClock,
  Check,
  Edit,
  Folder,
  GitBranch,
  GitPullRequest,
  Laptop,
  MoreHorizontal,
  Pin,
  Undo2,
} from '../code/icons'
import { Button, type ButtonProps } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { Tooltip } from '../ui/tooltip'

import { CodeTaskStatus } from './CodeTaskStatus'
import { ProjectMark } from './ProjectMark'
import { useCodeTaskRow } from './useCodeTaskRow.ts'

export const CodeTaskRow = memo(function CodeTaskRow(props: Parameters<typeof useCodeTaskRow>[0]) {
  const taskRow = useCodeTaskRow(props)
  const {
    currentGroups,
    item,
    task,
    project,
    computer,
    facts,
    shelf,
    pressed,
    org,
    chosen,
    pull,
    description,
    showMenu,
    canManage,
    settleLabel,
    canAttach,
    attach,
  } = taskRow

  const { hasDraft } = props
  const muted = !item.active && !item.unread && item.taskState === 'idle'
  const changeSnooze = (duration?: number) =>
    void currentGroups().change([item], {
      snoozedUntil: duration ? new Date(Date.now() + duration).toISOString() : null,
    })

  const settled = shelf === 'Settled'
  const buttonProps = {
    variant: 'plain',
    type: 'button',
    'data-code-task-key': item.key,
    'aria-current': item.active ? 'page' : undefined,
    'aria-pressed': pressed,
    onKeyDown: (e) => {
      if (
        canManage &&
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        e.preventDefault()
        e.stopPropagation()
        const { names, sections, move } = currentGroups()
        const name = names.find((group) => sections.get(group)?.some((row) => row.key === item.key))

        if (!name) return
        const list = sections.get(name)!
        const i = list.findIndex((row) => row.key === item.key)

        if (e.key === 'ArrowUp' && i > 0) move(item, name, list[i - 1])
        else if (e.key === 'ArrowDown' && i < list.length - 1) move(item, name, list[i + 2])

        return
      }
      if (e.key === 'F10' && e.shiftKey) {
        e.preventDefault()
        const rect = e.currentTarget.getBoundingClientRect()

        showMenu(rect.left, rect.bottom)
      }
    },
    onClick: (e) => {
      const {
        order,
        anchor,
        selection,
        setSelection,
        setAnchor,
        input: { select, sessionId },
      } = currentGroups()
      const start = order.findIndex(
        (r) => r.key === (anchor ?? (sessionId ? `agent-session:${sessionId}` : undefined)),
      )
      const end = order.findIndex((r) => r.key === item.key)

      if (e.shiftKey && start >= 0)
        setSelection(order.slice(Math.min(start, end), Math.max(start, end) + 1).map((r) => r.key))
      else if (e.metaKey || e.ctrlKey) {
        setAnchor(item.key)
        setSelection(
          chosen ? selection.filter((key) => key !== item.key) : [...selection, item.key],
        )
      } else {
        setAnchor(item.key)
        setSelection([])
        select(item.key)
      }
    },
  } satisfies ButtonProps & { 'data-code-task-key': string }

  return (
    <div
      key={item.key}
      data-task-reflow-key={item.key}
      className={clsx(
        'group/thread relative rounded-md transition-colors duration-[var(--duration-quick)]',
        item.active || chosen
          ? 'bg-state-selected'
          : hasDraft
            ? 'bg-status-warning/[0.055] hover:bg-state-hover'
            : 'hover:bg-state-hover',
      )}
      data-code-file-drop={canAttach ? task?.sessionId : undefined}
      ref={(element) => {
        if (!element) return
        if (canAttach) taskFileTargets.set(element, attach)

        return () => {
          taskFileTargets.delete(element)
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        showMenu(e.clientX, e.clientY)
      }}
      onDragOver={(e) => {
        if (dataTransferHasFiles(e.dataTransfer)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = canAttach ? 'copy' : 'none'
        }
      }}
      onDrop={(e) => {
        if (!dataTransferHasFiles(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        if (canAttach) attach(dropAttachmentPaths(e.dataTransfer))
      }}
    >
      {settled ? (
        <Tooltip
          side="right"
          align="start"
          delay={220}
          content={<SettledDetails row={taskRow} />}
          trigger={
            <Button
              {...buttonProps}
              className="flex h-9 w-full min-w-0 items-center gap-2.5 rounded-md px-2.5 text-left"
            />
          }
        >
          <span className="shrink-0 opacity-60 group-hover/thread:opacity-100 group-focus-within/thread:opacity-100">
            <SettledMark project={project} />
          </span>
          <span
            className={clsx(
              'min-w-0 flex-1 truncate text-sm group-hover/thread:text-primary group-focus-within/thread:text-primary',
              item.active || chosen ? 'text-primary' : 'text-tertiary/90',
            )}
          >
            {item.label}
          </span>
          {hasDraft && (
            <Edit aria-label={t('Unsent draft')} className="size-3 shrink-0 text-status-warning" />
          )}
          <span className="flex min-w-8 shrink-0 justify-end text-xs text-tertiary/90 group-hover/thread:opacity-0 group-focus-within/thread:opacity-0">
            <CodeTaskStatus row={taskRow} now={props.now} />
          </span>
        </Tooltip>
      ) : (
        <Button
          {...buttonProps}
          title={description || undefined}
          className="flex h-[4.875rem] w-full min-w-0 flex-col justify-center gap-0.5 rounded-md px-2.5 text-left"
        >
          <span className="flex h-5 w-full min-w-0 items-center gap-1.5 text-xs text-tertiary">
            {hasDraft && (
              <Edit
                aria-label={t('Unsent draft')}
                className="size-3.5 shrink-0 text-status-warning"
              />
            )}
            {project ? <ProjectMark project={project} /> : <Folder className="size-4 shrink-0" />}
            {org?.pinned && <Pin aria-label={t('Pinned')} className="size-3 shrink-0 -rotate-45" />}
            <span className="min-w-0 flex-1 truncate">{project?.name ?? t('Project task')}</span>
            <span className="ml-auto flex min-w-[4.5rem] shrink-0 items-center justify-end gap-1 transition-opacity duration-[var(--duration-quick)] group-hover/thread:opacity-0 group-has-[[data-row-controls]:focus-within]/thread:opacity-0 group-has-[[data-popup-open]]/thread:opacity-0">
              <CodeTaskStatus row={taskRow} now={props.now} />
            </span>
          </span>
          <span
            className={clsx(
              'w-full truncate text-sm',
              muted ? 'font-normal text-secondary' : 'font-medium text-primary',
            )}
          >
            {item.label}
          </span>
          <span className="flex h-4 w-full min-w-0 items-center gap-1.5 text-xs text-tertiary">
            <Laptop className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate" title={description || undefined}>
              {project ? computer : (task?.runtimeLabel ?? t('Shared task'))}
            </span>
            {pull && (
              <span
                title={`${pull.title} · ${pull.health?.replaceAll('_', ' ') ?? pull.state}`}
                className={clsx(
                  'inline-flex shrink-0 items-center gap-0.5 tabular-nums',
                  pull.health && 'text-danger',
                )}
              >
                <GitPullRequest className="size-3" />
                {pull.number}
              </span>
            )}
            {facts && Boolean(facts.count) && facts.branch && (
              <span
                title={facts.branch}
                className="inline-flex shrink-0 items-center gap-0.5 tabular-nums"
              >
                <GitBranch className="size-3" />
                {facts.count}
                {facts.truncated ? '+' : ''}
              </span>
            )}
            {task?.agentRuntime && (
              <AgentProviderIcon provider={task.agentRuntime} style={{ width: 15, height: 15 }} />
            )}
          </span>
        </Button>
      )}
      <div
        data-row-controls
        className={clsx(
          settled &&
            'group-focus-within/thread:opacity-100 group-focus-within/thread:pointer-events-auto',
          'pointer-events-none absolute right-1.5 top-1.5 flex items-center opacity-0 transition-opacity duration-[var(--duration-quick)] group-hover/thread:pointer-events-auto group-hover/thread:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 has-[[data-popup-open]]:pointer-events-auto has-[[data-popup-open]]:opacity-100',
        )}
      >
        {canManage &&
          (shelf === 'Snoozed' ? (
            <IconButton
              size="sm"
              icon={<AlarmClock />}
              label={t('Wake')}
              onClick={() => changeSnooze()}
            />
          ) : (
            shelf !== 'Settled' &&
            item.dot !== 'waiting' && (
              <Menu>
                <MenuTrigger
                  aria-label={t('Snooze task')}
                  title={t('Snooze task')}
                  render={<Button variant="plain" />}
                  className="inline-flex size-6 items-center justify-center rounded-md text-tertiary hover:bg-state-selected hover:text-primary"
                >
                  <AlarmClock size={14} />
                </MenuTrigger>
                <MenuContent align="end" className="w-40">
                  <MenuItem onClick={() => changeSnooze(3600000)}>{t('For 1 hour')}</MenuItem>
                  <MenuItem onClick={() => changeSnooze(86400000)}>{t('For 1 day')}</MenuItem>
                  <MenuItem onClick={() => changeSnooze(604800000)}>{t('For 1 week')}</MenuItem>
                </MenuContent>
              </Menu>
            )
          ))}
        {canManage &&
          item.taskState !== 'working' &&
          item.dot !== 'waiting' &&
          shelf !== 'Working' && (
            <IconButton
              size="sm"
              label={settleLabel}
              icon={org?.settledAt ? <Undo2 /> : <Check />}
              onClick={() => void currentGroups().change([item], { settled: !org?.settledAt })}
            />
          )}
        {(!settled || !canManage) && (
          <IconButton
            size="sm"
            icon={<MoreHorizontal />}
            label={t('More actions for {title}', { title: item.label })}
            aria-haspopup="menu"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()

              showMenu(rect.left, rect.bottom)
            }}
          />
        )}
      </div>
    </div>
  )
})

type TaskRow = ReturnType<typeof useCodeTaskRow>

function SettledMark({ project }: Pick<TaskRow, 'project'>) {
  if (!project) return <Folder className="size-4" />
  if (project.icon) return <ProjectMark project={project} />
  const letters = Array.from(project.name.trim())

  return (
    <span
      aria-hidden
      className="grid size-4 place-items-center rounded bg-state-selected text-[8px] font-semibold uppercase text-secondary"
    >
      {letters[0]}
      {letters.length > 1 && letters.at(-1)}
    </span>
  )
}

function SettledDetails({ row }: { row: TaskRow }) {
  const { item, project, computer, task, facts, model, pull } = row

  return (
    <span className="flex min-w-0 flex-col gap-1.5 px-0.5 py-1 text-xs [overflow-wrap:anywhere]">
      <span className="mb-0.5 font-medium text-primary">{item.label}</span>
      <span className="flex items-center gap-2">
        <SettledMark project={project} />
        {project?.name ?? t('Project task')}
      </span>
      {computer && (
        <span className="flex items-center gap-2">
          <Laptop className="size-4 shrink-0" />
          {computer}
        </span>
      )}
      {facts?.branch && (
        <span className="flex items-center gap-2">
          <GitBranch className="size-4 shrink-0" />
          {facts.branch}
        </span>
      )}
      {(model || task?.runtimeLabel) && (
        <span className="flex items-center gap-2">
          {task?.agentRuntime && (
            <AgentProviderIcon provider={task.agentRuntime} className="size-4 shrink-0" />
          )}
          {model || task?.runtimeLabel}
        </span>
      )}
      {pull && (
        <span className="flex items-center gap-2">
          <GitPullRequest className="size-4 shrink-0" />#{pull.number} ·{' '}
          {pull.health?.replaceAll('_', ' ') ?? pull.state}
        </span>
      )}
    </span>
  )
}
