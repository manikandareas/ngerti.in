import { watchStamp } from '../../app/workspace/code/codeNotices'
import { t } from '../../i18n'
import { CircleCheck, CircleDashed, AlertCircle, AlarmClock } from '../code/icons'
import { Badge } from '../ui/badge'

import type { useCodeTaskRow } from './useCodeTaskRow'

function elapsed(iso: string | null | undefined, now: number) {
  if (!iso) return
  const minutes = Math.floor((now - Date.parse(iso)) / 60000)

  if (!Number.isFinite(minutes)) return
  if (minutes < 1) return t('now')
  if (minutes < 60) return `${String(minutes)}m`
  if (minutes < 1440) return `${String(Math.floor(minutes / 60))}h`
  if (minutes < 43200) return `${String(Math.floor(minutes / 1440))}d`

  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

type TaskRow = ReturnType<typeof useCodeTaskRow>

function issueLabel(task: TaskRow['task']) {
  if (task?.projectRecoveryId) return t('Check recovery')
  const runtime = task?.runtimeState

  if (runtime?.state === 'interrupted') return t('Interrupted')
  if (
    task?.workspace?.state === 'failed' ||
    runtime?.automation?.error ||
    ['failed', 'resume_failed'].includes(runtime?.phase ?? '')
  )
    return t('Failed')
}

function activeStatus({ task, item }: TaskRow, now: number) {
  const preparing = task?.workspace?.state === 'preparing'

  if (!preparing && item.taskState !== 'working') return null
  const start = task?.activeRun?.startedAt

  return (
    <Badge variant="attention">
      <CircleDashed size={15} className="motion-safe:animate-spin" />
      {preparing ? t('Preparing') : t('Working')}
      {start && now - Date.parse(start) >= 60000 && <span>{elapsed(start, now)}</span>}
    </Badge>
  )
}

export function CodeTaskStatus({ row, now }: { row: TaskRow; now: number }) {
  const { item, shelf, snoozeLabel, task } = row
  const issue = issueLabel(task)

  if (issue)
    return (
      <Badge variant="destructive">
        <AlertCircle size={15} />
        {issue}
      </Badge>
    )
  if (item.dot === 'waiting')
    return (
      <Badge variant="warning">
        <AlertCircle size={15} />
        {t('Needs input')}
      </Badge>
    )
  if (shelf === 'Snoozed')
    return (
      <Badge variant="subtle">
        <AlarmClock size={14} />
        {snoozeLabel}
      </Badge>
    )
  const activity = activeStatus(row, now)

  if (activity) return activity
  if (task && watchStamp(task)) return <Badge variant="attention">{t('Updated')}</Badge>
  if (shelf === 'Working')
    return (
      <Badge variant="subtle">
        <CircleDashed size={15} />
        {t('Watching')}
      </Badge>
    )
  if (shelf !== 'Settled' && item.unread)
    return (
      <Badge variant="success">
        <CircleCheck size={15} />
        {t('Done')}
      </Badge>
    )

  return <span className="tabular-nums">{elapsed(item.lastActiveAt, now) ?? item.time}</span>
}
