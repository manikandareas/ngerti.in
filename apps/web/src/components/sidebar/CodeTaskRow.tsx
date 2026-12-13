import { taskFileTargets, dropOnTask } from '../../app/workspace/code/taskDrop'
import { dataTransferHasFiles } from '../agent/panel/attachmentDrag'
import { dropAttachmentPaths } from '../agent/panel/composerTransfer'
import clsx from 'clsx'
import { watchStamp } from '../../app/workspace/code/codeNotices'
import {
  AlarmClock,
  Check,
  Folder,
  GitBranch,
  GitPullRequest,
  Laptop,
  MoreHorizontal,
  Pin,
  Undo2,
} from '../code/icons'
import { t } from '../../i18n'
import { AgentProviderIcon } from '../agent/panel/icons'
import { memo } from 'react'
import type { AgentConversation } from '../../api'
import type { Project } from '../../lib/projectRegistry'
import { StatusDot } from '../ui/status-dot'
import type { Item } from './types'
import { ProjectMark } from './ProjectMark'
import type { TaskGroups } from './useCodeTaskGroups'

const actionClass =
  'inline-flex size-6 shrink-0 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus [&_svg]:size-3.5'

export const CodeTaskRow = memo(function CodeTaskRow({
  currentGroups,
  item,
  task,
  project,
  computer,
  facts,
  shelf,
  now,
  pressed,
}: {
  currentGroups: () => TaskGroups
  item: Item
  task?: AgentConversation
  project?: Project
  computer?: string
  facts: ReturnType<TaskGroups['details']>
  shelf: ReturnType<TaskGroups['shelfFor']>
  now: number
  pressed?: boolean
}) {
  const org = item.projectOrganization
  const chosen = pressed === true
  const pull = task?.linkedResources?.find(
    (resource) => resource.provider === 'github' && resource.kind !== 'issue' && resource.number,
  )
  const usage = task?.tokenUsage
  const description = [
    task?.isOwner ? task?.workspace?.path : undefined,
    facts?.branch,
    facts?.model ?? (usage?.providers?.length === 1 ? usage.providers[0]?.modelId : undefined),
    usage?.totalTokens !== undefined
      ? t('{count} tokens', { count: usage.totalTokens.toLocaleString() })
      : undefined,
    pull
      ? '#' + String(pull.number) + ' · ' + (pull.health?.replaceAll('_', ' ') ?? pull.state)
      : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
  const snooze = org?.snoozedUntil ? new Date(org.snoozedUntil) : undefined
  const snoozeLabel =
    snooze && snooze.getFullYear() >= 9999
      ? t('Until woken')
      : snooze?.toLocaleString(
          undefined,
          snooze.toDateString() === new Date(now).toDateString()
            ? { hour: '2-digit', minute: '2-digit' }
            : { month: 'short', day: 'numeric' },
        )
  const showMenu = (x: number, y: number) =>
    currentGroups().input.menu({ x, y, item: { ...item, task: true } })
  const canManage = Boolean(task?.isOwner && project)
  const settleLabel = org?.settledAt ? t('Reopen task') : t('Settle task')
  const canAttach = !!task && !task.readOnly && !task.archivedAt && !item.readOnlyChat
  const attach = (files: Promise<string[]>) => {
    if (!canAttach) return
    const { teamId, paneId } = currentGroups().input

    void dropOnTask(teamId, paneId, task.sessionId, files).then((saved) => {
      const {
        listRef,
        setSelection,
        input: { sessionId, select },
      } = currentGroups()

      if (!saved || !listRef.current?.isConnected) return
      setSelection([])
      if (task.sessionId !== sessionId) select(item.key)
    })
  }

  return (
    <div
      key={item.key}
      className={clsx(
        'group/thread relative rounded-lg hover:bg-[var(--sidebar-overlay-hover)]',
        (item.active || chosen) && 'bg-[var(--sidebar-overlay-active)]',
      )}
      data-code-file-drop={canAttach ? task.sessionId : undefined}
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
      <button
        type="button"
        data-code-task-key={item.key}
        aria-current={item.active ? 'page' : undefined}
        aria-pressed={pressed}
        title={description || undefined}
        className="flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left focus-visible:outline-line-active"
        onKeyDown={(e) => {
          if (
            canManage &&
            (e.metaKey || e.ctrlKey) &&
            e.shiftKey &&
            (e.key === 'ArrowUp' || e.key === 'ArrowDown')
          ) {
            e.preventDefault()
            e.stopPropagation()
            const { names, sections, move } = currentGroups()
            const name = names.find((group) =>
              sections.get(group)?.some((row) => row.key === item.key),
            )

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
        }}
        onClick={(e) => {
          const {
            order,
            anchor,
            selection,
            setSelection,
            setAnchor,
            input: { select, sessionId },
          } = currentGroups()
          const start = order.findIndex(
            (r) => r.key === (anchor ?? (sessionId ? 'agent-session:' + sessionId : undefined)),
          )
          const end = order.findIndex((r) => r.key === item.key)

          if (e.shiftKey && start >= 0)
            setSelection(
              order.slice(Math.min(start, end), Math.max(start, end) + 1).map((r) => r.key),
            )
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
        }}
      >
        <span className="flex w-full min-w-0 items-center gap-1.5 text-[11px] text-tertiary">
          {project ? <ProjectMark project={project} /> : <Folder className="size-3.5 shrink-0" />}
          <span className="min-w-0 truncate">{project?.name ?? t('Project task')}</span>
          {org?.pinned && <Pin aria-label={t('Pinned')} className="size-3 shrink-0 -rotate-45" />}
          <span className="ml-auto flex shrink-0 items-center gap-1 group-hover/thread:invisible group-focus-within/thread:invisible">
            {item.dot !== 'unread' && item.trailing}
            {shelf === 'Snoozed' ? (
              <>
                <AlarmClock className="size-3" />
                {snoozeLabel}
              </>
            ) : task?.projectRecoveryId ? (
              t('Check recovery')
            ) : task?.workspace?.state === 'preparing' ? (
              t('Preparing')
            ) : task?.workspace?.state === 'failed' ||
              task?.runtimeState?.state === 'interrupted' ? (
              t('Interrupted')
            ) : item.dot === 'waiting' ? (
              t('Needs input')
            ) : task && watchStamp(task) ? (
              t('Updated')
            ) : item.taskState === 'working' ? (
              t('Working')
            ) : shelf === 'Working' ? (
              t('Watching')
            ) : (
              item.time
            )}
          </span>
        </span>
        <span className="flex w-full items-center gap-1.5">
          <span
            className={clsx(
              'flex-1 truncate text-[13px] text-primary',
              item.unread && 'font-semibold',
            )}
          >
            {item.label}
          </span>
          {item.unread && <StatusDot tone="unread" label={t('Unread')} />}
        </span>
        <span className="flex w-full min-w-0 items-center gap-1.5 text-[11px] text-tertiary">
          <Laptop className="size-3 shrink-0" />
          <span className="min-w-0 flex-1 truncate" title={description || undefined}>
            {project ? computer : (task?.runtimeLabel ?? t('Shared task'))}
          </span>
          {pull && (
            <span
              title={pull.title + ' · ' + (pull.health?.replaceAll('_', ' ') ?? pull.state)}
              className={clsx(
                'inline-flex shrink-0 items-center gap-0.5 tabular-nums',
                pull.health && 'text-danger',
              )}
            >
              <GitPullRequest className="size-3" />
              {pull.number}
            </span>
          )}
          {facts?.branch && (
            <span
              title={facts.branch}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-[var(--sidebar-overlay-hover)] px-1 font-mono text-[10.5px] tabular-nums"
            >
              <GitBranch className="size-3" />
              {facts.count}
              {facts.truncated ? '+' : ''}
            </span>
          )}
          {task?.agentRuntime && (
            <AgentProviderIcon provider={task.agentRuntime} style={{ width: 13, height: 13 }} />
          )}
        </span>
      </button>
      <div className="absolute right-1 top-1 flex opacity-0 group-hover/thread:opacity-100 group-focus-within/thread:opacity-100">
        {canManage && item.taskState === 'idle' && (
          <button
            type="button"
            className={actionClass}
            aria-label={settleLabel}
            title={settleLabel}
            onClick={() => void currentGroups().change([item], { settled: !org?.settledAt })}
          >
            {org?.settledAt ? <Undo2 /> : <Check />}
          </button>
        )}
        <button
          type="button"
          className={actionClass}
          aria-label={t('More actions for {title}', { title: item.label })}
          aria-haspopup="menu"
          title={t('More actions')}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()

            showMenu(rect.left, rect.bottom)
          }}
        >
          <MoreHorizontal />
        </button>
      </div>
    </div>
  )
})
