import { useEffect, useRef } from 'react'
import { t } from '../../../i18n'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../accountStorage'
import { loadSettings } from './codePreferences'
import type { AgentConversation } from '../../../api'
import type { WorkspaceNotice } from '../../../workspace-notification-center'

type EventKind = 'turn' | 'input' | 'watch'
type Receipt = { at: number; key: string; event?: string }
const key = 'ngertiin.code.notices.v1'

// One receipt covers the live turn and its arrival in the shared task listing.
// Store identifiers and timestamps only. No prompt, file, question or title crosses windows.
export async function deliverCodeNotice(
  input: WorkspaceNotice,
  kind: EventKind,
  show: (item: WorkspaceNotice) => void,
) {
  const scope = accountScoped(key)
  const deliver = () => {
    if (scope !== accountScoped(key)) return
    const now = Date.now()
    const identity = JSON.stringify([
      input.teamId,
      input.sessionId,
      kind === 'watch' ? 'watch' : 'turn',
    ])
    let receipts: Receipt[] = []

    try {
      const rows = JSON.parse(readAccountStorage(key) ?? '[]')

      if (Array.isArray(rows))
        receipts = rows.filter((row) => row?.at > now - 86_400_000 && row.at <= now)
    } catch {
      /* A fresh list is safe. */
    }
    const last = receipts.find((row) => row.key === identity)

    if (
      last &&
      ((input.messageId && last.event === input.messageId) ||
        (now - last.at < 12_000 && (!input.messageId || !last.event)))
    )
      return
    const id = input.messageId
    const current = { at: now, key: identity, ...(id ? { event: id } : {}) }

    writeAccountStorage(
      key,
      JSON.stringify([current, ...receipts.filter((row) => row.key !== identity)].slice(0, 256)),
    )
    const { notifications } = loadSettings()

    if (notifications === 'off') return
    const body =
      kind === 'input'
        ? t('A Code task needs your input.')
        : kind === 'watch'
          ? t('A linked pull request or issue changed.')
          : t('A Code task has an update.')

    show({
      sessionId: input.sessionId,
      teamId: input.teamId,
      messageId: 'code-' + kind + '-' + String(id ?? now),
      title: notifications === 'preview' && input.title ? input.title : t('Ngertiin · Code'),
      body,
    })
  }

  if (typeof navigator !== 'undefined' && navigator.locks) {
    let acquired = false

    try {
      await navigator.locks.request(scope, () => {
        acquired = true
        deliver()
      })

      return
    } catch (error) {
      if (acquired) throw error
    }
  }
  deliver()
}

export function watchStamp(row: AgentConversation) {
  return row.linkedResources
    ?.filter(
      (item) =>
        item.watch?.mode !== 'off' &&
        item.watch?.changedAt &&
        item.watch.digest !== item.watch.lastSeen,
    )
    .map((item) => item.watch!.changedAt!)
    .sort()
    .at(-1)
}

export function getsCodeUpdates(row: AgentConversation) {
  if (!row.workspace?.projectId || row.archivedAt || !(row.watching ?? row.isOwner)) return false
  const org = row.projectOrganization

  if (row.inputRequests?.length || watchStamp(row)) return true
  const active = Date.parse(row.lastActiveAt ?? '') || 0

  return !(
    (org?.snoozedUntil &&
      Date.parse(org.snoozedUntil) > Date.now() &&
      (!org.snoozedAt || active <= Date.parse(org.snoozedAt))) ||
    (org?.settledAt && active <= Date.parse(org.settledAt))
  )
}

export function useCodeNotices(teamId: string, rows?: AgentConversation[]) {
  const previous = useRef<{ teamId: string; rows: Map<string, AgentConversation> } | null>(null)

  useEffect(() => {
    if (!rows) return
    const known = previous.current?.teamId === teamId ? previous.current.rows : undefined
    const current = new Map<string, AgentConversation>()

    for (const row of rows) {
      if (!getsCodeUpdates(row)) continue
      const { sessionId } = row

      current.set(sessionId, row)
      const old = known?.get(sessionId)

      if (!known || old === row) continue
      const question = row.inputRequests?.find(
        (request) => !old?.inputRequests?.some((item) => item.id === request.id),
      )
      const changed = watchStamp(row)
      const turn =
        (row.activitySeq ?? 0) > (old?.activitySeq ?? 0) &&
        (row.activitySeq ?? 0) > (row.readSeq ?? 0)
      const kind = question
        ? 'input'
        : old && changed && changed !== watchStamp(old)
          ? 'watch'
          : turn
            ? 'turn'
            : undefined

      if (!kind || (!old && Date.parse(row.createdAt) < Date.now() - 60_000)) continue
      const messageId = question?.id ?? (kind === 'watch' ? changed : String(row.activitySeq))

      void window.api
        .agentNotifyStopped({
          sessionId,
          teamId,
          title: row.title,
          body: '',
          code: kind,
          messageId,
        })
        .catch(() => {})
    }
    previous.current = { teamId, rows: current }
  }, [teamId, rows])
}
