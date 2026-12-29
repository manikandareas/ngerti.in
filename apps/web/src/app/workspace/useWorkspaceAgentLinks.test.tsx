import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { createElement } from 'react'

import type { AgentChatDeepLinkPayload } from '../../api'
import type { AgentPromptSeed } from '../../app/workspaceTabState'

const TEAM = '0123456789abcdef01234567'

test('a Flow deep link opens a Bot and keeps its prompt and attachments for review', async () => {
  const { Window } = await import('happy-dom')
  const dom = new Window()
  let deepLink: ((payload: AgentChatDeepLinkPayload) => void) | undefined
  const api = new Proxy(
    {},
    {
      get: (_target, name: string) =>
        name === 'onAgentChatDeepLink'
          ? (cb: (payload: AgentChatDeepLinkPayload) => void) => {
              deepLink = cb

              return () => {}
            }
          : name.startsWith('on')
            ? () => () => {}
            : () => new Promise(() => {}),
    },
  )

  Object.assign(dom, { api })
  const values = {
    window: dom,
    Event: dom.Event,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { setSidebarMode, sidebarMode } = await import('../../components/sidebar/sidebarModeStore')
  const { createWorkspaceState } = await import('./store/workspaceState')
  const { createWorkspaceStore } = await import('./store/workspaceStore')
  const { useWorkspaceAgentLinks } = await import('./useWorkspaceAgentLinks')
  const { useWorkspaceScopeActions } = await import('./useWorkspaceScopeActions')
  const store = createWorkspaceStore({
    ...createWorkspaceState(),
    teamsKnown: true,
    teamScope: { kind: 'team', teamId: TEAM },
  })
  let queue: AgentPromptSeed[] = []
  const Pane = () => {
    const { openAgentChatWithPrompt } = useWorkspaceScopeActions({
      workspaceStore: store,
      workspaceActions: store.actions,
      setWorkspaceDockExpanded: () => {},
      chatPromptNonceRef: { current: 0 },
      setPendingChatPromptQueue: (next: (prev: AgentPromptSeed[]) => AgentPromptSeed[]) => {
        queue = next(queue)
      },
    } as never)

    useWorkspaceAgentLinks({
      user: { id: 'u1' },
      workspaceStore: store,
      workspaceActions: store.actions,
      openAgentChatWithPrompt,
    } as never)

    return null
  }
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    setSidebarMode(TEAM, 0)
    await act(async () => {
      root.render(createElement(Pane))
    })
    await act(async () => {
      deepLink?.({
        prompt: 'Look at this log.',
        files: ['/project/check.log'],
        autoSend: true,
      } as AgentChatDeepLinkPayload)
    })

    assert.equal(sidebarMode(TEAM, 0), 0)
    assert.equal(store.getState().openingBotChat, true)
    assert.deepEqual(
      queue.map((seed) => [seed.text, seed.filePaths, seed.autoSend, seed.newChat, seed.botTeamId]),
      [['Look at this log.', ['/project/check.log'], false, undefined, TEAM]],
    )
  } finally {
    await act(async () => {
      root.unmount()
    })
    await dom.happyDOM.close()
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
