import { isPageVisible, subscribePageVisibility } from './lib/pixel-avatar/page-visibility.ts'
import { createWorkspaceNotificationCenter } from './workspace-notification-center.ts'
import { workspaceDesktopBridge } from './workspace-oauth.ts'
import { workspaceDocumentSignal } from './workspace-request.ts'

import type { AgentFocusSessionPayload } from './api/app-types'

const listeners = new Set<(payload: AgentFocusSessionPayload) => void>()
let pendingActivation: AgentFocusSessionPayload | undefined
let unsubscribeVisibility: (() => void) | undefined

const center = createWorkspaceNotificationCenter({
  focused: () => isPageVisible() && document.hasFocus(),
  system(notice, open, closed, failed) {
    const desktop = workspaceDesktopBridge()

    if (desktop?.showNotification)
      return desktop.showNotification(notice.title, notice.body, open, closed, failed)
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return null
    const notification = new Notification(notice.title, {
      body: notice.body,
      ...(notice.messageId
        ? { tag: `${notice.teamId ?? ''}/${notice.sessionId}/${notice.messageId}` }
        : {}),
    })

    notification.onclick = open
    notification.onclose = closed
    notification.onerror = failed

    return notification
  },
  fallback(notice, open) {
    void Promise.all([import('./components/ui/toast'), import('./i18n')])
      .then(([{ toast }, { t }]) => {
        if (workspaceDocumentSignal().aborted) return
        toast.info(notice.title, notice.body, {
          action: { label: t('Open conversation'), onClick: open },
        })
      })
      .catch(() => {})
  },
  activate({ sessionId, teamId }) {
    window.focus()
    void workspaceDesktopBridge()
      ?.focusWindow?.()
      .catch(() => {})
    const payload = { sessionId, teamId }

    if (!listeners.size) pendingActivation = payload
    else for (const listener of listeners) listener(payload)
  },
})

function startVisibilityListener() {
  if (unsubscribeVisibility || workspaceDocumentSignal().aborted) return
  unsubscribeVisibility = subscribePageVisibility(center.flush)
  window.addEventListener('focus', center.flush)
}

export const workspaceNotifications = {
  agentNotifyStopped: async (notice) => {
    startVisibilityListener()
    if (notice.code) {
      const { deliverCodeNotice } = await import('./app/workspace/code/codeNotices')

      return deliverCodeNotice(notice, notice.code, (input) => center.notify(input))
    }
    center.notify(notice)
  },
  agentNotifyMention: async (notice) => {
    startVisibilityListener()
    center.notify(notice)
  },
  onAgentFocusSession: (listener) => {
    if (workspaceDocumentSignal().aborted) return () => {}
    startVisibilityListener()
    listeners.add(listener)
    if (pendingActivation) {
      const payload = pendingActivation

      queueMicrotask(() => {
        if (!listeners.has(listener) || pendingActivation !== payload) return
        pendingActivation = undefined
        listener(payload)
      })
    }

    return () => {
      listeners.delete(listener)
    }
  },
} satisfies Partial<Window['api']>

export function closeWorkspaceNotifications() {
  center.close()
  unsubscribeVisibility?.()
  unsubscribeVisibility = undefined
  window.removeEventListener('focus', center.flush)
  listeners.clear()
  pendingActivation = undefined
}
