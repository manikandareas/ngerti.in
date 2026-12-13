import { accountScoped } from '../../../app/accountStorage.ts'
import type { AgentMessageMention } from '../../../api/agent-types'
import type { Message, Tab } from './model'

// A failed transfer has never reached /chat or /steer. Keep a lightweight retry next to
// its local File handles, independent of the live tab, server queue and current draft.
type Upload = {
  id: string
  toastId?: string
  text: string
  filePaths: string[]
  mentions?: AgentMessageMention[]
  turnKind?: Message['turnKind']
  questionId?: string
  mode?: 'queue'
}

export function uploadScope(teamId: string | undefined, tab: Tab) {
  return accountScoped(
    JSON.stringify([teamId, tab.sessionId, tab.workspace?.projectId, tab.runtimeId]),
  )
}

const pending = new Map<string, Upload[]>()
const observers = new Set<() => void>()

export function observeFailedUploads(callback: () => void) {
  observers.add(callback)

  return () => {
    observers.delete(callback)
  }
}

export function failedUploads(key: string) {
  return pending.get(key)
}

export function keepFailedUpload(key: string, draft: Upload) {
  pending.set(key, [...(pending.get(key) ?? []), draft])
  for (const update of observers) update()
}

export function removeFailedUpload(key: string, draft: Upload) {
  const items = pending.get(key)

  if (!items?.includes(draft)) return false
  const rest = items.filter((item) => item !== draft)

  if (rest.length) pending.set(key, rest)
  else pending.delete(key)
  for (const update of observers) update()

  return true
}

export function clearFailedUploads() {
  pending.clear()
  for (const update of observers) update()
}
