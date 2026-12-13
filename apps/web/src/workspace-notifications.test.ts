import assert from 'node:assert/strict'
import test from 'node:test'

test('a workspace notification click raises the desktop and dispatches the existing conversation focus event', async () => {
  const originals = new Map(['window', 'document', 'Notification'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  let windowFocus = 0
  let nativeFocus = 0
  const notices: FixtureNotification[] = []

  class FixtureNotification {
    static readonly permission = 'granted'
    onclick?: () => void
    onclose?: () => void
    onerror?: () => void
    readonly title: string
    readonly options: NotificationOptions
    constructor(title: string, options: NotificationOptions) {
      this.title = title
      this.options = options
      notices.push(this)
    }
    close() { this.onclose?.() }
  }
  const window = Object.assign(new EventTarget(), {
    focus: () => { windowFocus++ },
    ngertiinDesktop: { focusWindow: async () => { nativeFocus++ } },
  })
  const document = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => false })

  Object.defineProperty(globalThis, 'window', { configurable: true, value: window })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document })
  Object.defineProperty(globalThis, 'Notification', { configurable: true, value: FixtureNotification })
  const { workspaceNotifications: api, closeWorkspaceNotifications: close } = await import('./workspace-notifications.ts?focus-fixture') as typeof import('./workspace-notifications.ts')
  const activated: unknown[] = []
  const unsubscribe = api.onAgentFocusSession((payload) => activated.push(payload))

  try {
    const args = { teamId: 'team-1', sessionId: 'group-chat', messageId: 'mention-1', title: 'Mention', body: 'Please review' }

    await api.agentNotifyMention(args)
    await api.agentNotifyMention(args)
    assert.equal(notices.length, 1)
    assert.equal(notices[0]?.title, 'Mention')
    notices[0]?.onclick?.()
    assert.equal(windowFocus, 1)
    assert.equal(nativeFocus, 1)
    assert.deepEqual(activated, [{ teamId: 'team-1', sessionId: 'group-chat' }])
    unsubscribe()
    close()
    notices[0]?.onclick?.()
    assert.equal(activated.length, 1)
  } finally {
    close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
