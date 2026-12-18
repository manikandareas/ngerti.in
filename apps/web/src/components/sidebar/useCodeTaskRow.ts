import { dropOnTask } from '../../app/workspace/code/taskDrop'
import { t } from '../../i18n'

import type { Item } from './types'
import type { TaskGroups } from './useCodeTaskGroups'
import type { AgentConversation } from '../../api'
import type { Project } from '../../lib/projectRegistry'

export function useCodeTaskRow({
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
  hasDraft: boolean
}) {
  const org = item.projectOrganization
  const chosen = pressed === true
  const pull = task?.linkedResources?.find(
    (resource) => resource.provider === 'github' && resource.kind !== 'issue' && resource.number,
  )
  const usage = task?.tokenUsage
  const model =
    facts?.model ?? (usage?.providers?.length === 1 ? usage.providers[0]?.modelId : undefined)
  const description = [
    task?.isOwner ? task?.workspace?.path : undefined,
    facts?.branch,
    model,
    usage?.totalTokens !== undefined
      ? t('{count} tokens', { count: usage.totalTokens.toLocaleString() })
      : undefined,
    pull
      ? `#${String(pull.number)} · ${pull.health?.replaceAll('_', ' ') ?? pull.state}`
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
  const canAttach = task !== undefined && !task.readOnly && !task.archivedAt && !item.readOnlyChat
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

  return {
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
    model,
    snoozeLabel,
    showMenu,
    canManage,
    settleLabel,
    canAttach,
    attach,
  }
}
