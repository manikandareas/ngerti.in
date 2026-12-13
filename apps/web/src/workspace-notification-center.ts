export type WorkspaceNotice = {
  title: string
  body: string
  sessionId: string
  teamId?: string
  messageId?: string
}

type PresentedNotice = { close(): void }
type Presentation = {
  focused(): boolean
  system(notice: WorkspaceNotice, open: () => void, closed: () => void, failed: () => void): PresentedNotice | null
  fallback(notice: WorkspaceNotice, open: () => void): void
  activate(notice: WorkspaceNotice): void
}

// Like the Electron notification host, retain only recent notifications and mentions.
export function createWorkspaceNotificationCenter(presentation: Presentation) {
  const announced = new Set<string>()
  const live = new Set<PresentedNotice>()
  const pending = new Map<string, WorkspaceNotice>()
  let closed = false

  function activate(notice: WorkspaceNotice) {
    if (!closed) presentation.activate(notice)
  }

  function flush() {
    if (closed || !presentation.focused()) return
    const notices = [...pending.values()]

    pending.clear()
    for (const notice of notices) presentation.fallback(notice, () => activate(notice))
  }

  function queue(notice: WorkspaceNotice) {
    if (closed) return
    // One latest fallback per conversation instead of an unbounded toast history.
    const key = `${notice.teamId ?? ''}/${notice.sessionId}`

    pending.delete(key)
    pending.set(key, notice)
    while (pending.size > 20) pending.delete(pending.keys().next().value!)
    flush()
  }

  return {
    notify(input: WorkspaceNotice) {
      if (closed || !input.sessionId) return
      if (input.messageId) {
        const key = `${input.teamId ?? ''}/${input.sessionId}/${input.messageId}`

        if (announced.has(key)) return
        announced.add(key)
        while (announced.size > 500) announced.delete(announced.values().next().value!)
      }
      // A focused user already has the conversation and Inbox badge in view.
      if (presentation.focused()) return
      const notice = { ...input, title: input.title.slice(0, 160), body: input.body.slice(0, 500) }
      let handle: PresentedNotice | null = null
      let settled = false
      const release = () => {
        settled = true
        if (handle) live.delete(handle)
      }

      try {
        handle = presentation.system(notice, () => {
          release()
          handle?.close()
          activate(notice)
        }, release, () => { release(); handle?.close(); queue(notice) })
      } catch {
        handle = null
      }
      if (!handle) queue(notice)
      else if (!settled) {
        live.add(handle)
        while (live.size > 50) {
          const oldest = live.values().next().value!

          live.delete(oldest)
          oldest.close()
        }
      }
    },
    flush,
    close() {
      closed = true
      for (const notice of live) notice.close()
      live.clear()
      pending.clear()
      announced.clear()
    },
  }
}
