import { setMessages } from '../i18n'
import messages from '../i18n/locales/id.json'

import { quiet } from './options'
import { bots, goal, routine, sampleChats, ticket } from './sample'

import type { SidebarFavoritesCloudSnapshot } from '../types'

let chats = sampleChats(!quiet)

export function resolveQuestion() {
  chats = sampleChats(false)
  window.dispatchEvent(new Event('preview-answer'))

  return Promise.resolve({ ok: true })
}

const page = (conversations: typeof chats) => ({ conversations, nextCursor: null, hasMore: false })

// Each preview has its own window. Neither reads nor writes cross into the workspace.
function ignoreEvent() {
  // The sample workspace has no event stream.
}

export function installPreview() {
  setMessages(messages)

  // HTTP gallery frames have no native randomUUID. Only simulated pins, drafts
  // and Bots use these IDs, and the frame discards its entire store on reload.
  if (typeof window.crypto.randomUUID !== 'function') {
    let serial = 0

    Object.defineProperty(window.crypto, 'randomUUID', {
      value: () => `00000000-0000-4000-8000-${String(++serial).padStart(12, '0')}`,
      configurable: true,
    })
  }

  let pins: SidebarFavoritesCloudSnapshot = {
    entries: bots.map(({ id, name }) => ({ key: `agent-session:dm-${id}`, label: name })),
    revision: 1,
    updatedAt: null,
  }
  const methods: Record<string, unknown> = {
    atlasGetSidebarFavorites: () => Promise.resolve(pins),
    atlasPutSidebarFavorites: (
      _team: string,
      entries: SidebarFavoritesCloudSnapshot['entries'],
    ) => {
      pins = { ...pins, entries, revision: pins.revision + 1 }

      return Promise.resolve(pins)
    },
    agentSidebarPages: () =>
      Promise.resolve({ pages: [page(chats), page([]), page([]), page([])] }),
    agentListConversations: (
      _team: string,
      options: { pendingDecision?: boolean; kind?: string },
    ) =>
      Promise.resolve(
        page(
          chats.filter((row) =>
            options.pendingDecision
              ? row.inputRequests?.length
              : !options.kind || options.kind === row.kind,
          ),
        ),
      ),
    agentListChannelMentions: () => Promise.resolve({ mentions: [] }),
    agentListTriggers: () => Promise.resolve([routine]),
    agentAnswerDecision: resolveQuestion,
    agentResolveDecision: resolveQuestion,
    agentSnoozeDecision: resolveQuestion,
    agentCreateChannel: () => Promise.resolve({ sessionId: 'group' }),
    agentFollowChanges: ignoreEvent,
    appSetNativeTheme: () => Promise.resolve(),
  }

  window.api = new Proxy({} as typeof window.api, {
    get(_target, key: string) {
      if (Object.hasOwn(methods, key)) return methods[key]
      if (key.startsWith('on')) return () => ignoreEvent

      return () => Promise.reject(new Error(`Unavailable in preview: ${key}`))
    },
  })
  const responses: Record<string, unknown> = {
    '/agent/proactive': {
      status: 'ready',
      chiefBotId: 'mochi',
      dmChannelId: 'dm-mochi',
      chiefName: 'Mochi',
    },
    '/agent/boards/activity': { attention: [], working: [ticket] },
    '/agent/goals': { goals: [goal] },
    '/agent/cloud': { routines: [], notices: [] },
  }
  const fetchAsset = window.fetch.bind(window)

  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href)

    if (
      url.origin === location.origin &&
      !url.pathname.startsWith('/_workspace/') &&
      url.pathname.startsWith('/assets/')
    )
      return fetchAsset(input, init)
    const path = url.pathname.replace(/^\/_workspace/, '')

    if (Object.hasOwn(responses, path)) return Response.json(responses[path])

    return Response.json({}, { status: 404 })
  }
}
