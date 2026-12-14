import { AGENTS, chatStore, detail, posts, message } from './sampleChats.ts'
import { ok, unsupported } from './sampleApi.ts'
import type { FixtureMethods } from './sampleApi.ts'
import { DM, accessOf, setAccess, teammates, credentialOptions, iso } from './sampleTeam.ts'
import { routines, triggers } from './sampleRoutines.ts'

// The Group Chat's Bots, as the Share card adds and removes them.
let groupAgents = AGENTS
let bypass = false

export const chatMethods: FixtureMethods = {
  agentListConversations: async (_team, options) => ({
    conversations: chatStore.conversations.filter((row) =>
      options?.pendingDecision
        ? row.inputRequests?.length
        : options?.kind === 'channel'
          ? row.kind === 'channel'
          : row.kind !== 'channel',
    ),
    nextCursor: null,
    hasMore: false,
  }),
  agentGetConversation: async (id) => detail(id),
  agentListChannelAgents: async (id) => ({
    agents: id === DM ? AGENTS.slice(0, 1) : groupAgents,
  }),
  agentAddChannelAgent: async (_id, _team, agentId) => {
    groupAgents = AGENTS.filter(
      (agent) => agent.sessionId === agentId || groupAgents.includes(agent),
    )

    return { agents: groupAgents }
  },
  agentRemoveChannelAgent: async (_id, _team, agentId) => {
    groupAgents = groupAgents.filter((agent) => agent.sessionId !== agentId)
  },
  agentGetConversationParticipants: async (id) => accessOf(id),
  agentInviteConversationParticipants: async (id, _team, userIds) =>
    setAccess(id, {
      participants: [
        ...accessOf(id).participants,
        ...teammates
          .filter((person) => userIds.includes(person.id))
          .map(({ id, name, email }) => ({
            id,
            name,
            email,
            isOwner: false,
            role: 'reply' as const,
          })),
      ],
    }),
  agentRemoveConversationParticipant: async (id, _team, userId) =>
    setAccess(id, { participants: accessOf(id).participants.filter((p) => p.id !== userId) }),
  agentSetConversationGeneralAccess: async (id, _team, generalAccess) =>
    setAccess(id, { generalAccess }),
  agentGetCredentialOptions: async () => credentialOptions,
  agentGetConversationCredentials: async (id) => ({
    credentialAccess: detail(id).credentialAccess,
    options: credentialOptions,
  }),
  agentUpdateConversationCredentials: async ({ sessionId, credentialAccess }) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === sessionId ? { ...r, credentialAccess } : r,
    )

    return { credentialAccess, options: credentialOptions }
  },
  agentGetAutoModeBypass: async () => ({ bypass }),
  agentSetAutoModeBypass: async (_id, value) => {
    bypass = value

    return { bypass }
  },
  agentMarkConversationRead: ok,
  agentRenameConversation: async (id, title) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === id ? { ...r, title } : r,
    )

    return detail(id)
  },
  agentSetConversationAvatar: async (id, avatar, _team, background) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === id ? { ...r, avatar, avatarBackground: background ?? r.avatarBackground } : r,
    )

    return { avatar }
  },
  agentSetChiefOfStaff: async (id) => {
    chatStore.conversations = chatStore.conversations.map((r) => ({
      ...r,
      isChiefOfStaff: r.sessionId === id,
    }))

    return ok()
  },
  agentSetConversationArchived: async (id, archived) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === id ? { ...r, archivedAt: archived ? iso() : undefined } : r,
    )

    return { ok: true, archived, sessionIds: [id] }
  },
  agentListTriggers: async (_team, id) => routines(id),
  agentUpdateTrigger: async (id, patch) => {
    for (const rows of triggers.values()) {
      const row = rows.find((r) => r.id === id)

      if (row) return Object.assign(row, patch)
    }

    return unsupported(id)
  },
  agentGetSessionConfig: async () => ({ status: 'ready', options: [] }),
  agentGetRuntimeState: async (id) => detail(id).runtimeState ?? { state: 'idle' },
  agentGetSessionRuntime: async () => ({ runtimeId: 'rt-codex', provider: 'codex' }),
  agentDismissDecision: async (id, requestId) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === id
        ? { ...r, inputRequests: r.inputRequests?.filter((q) => q.id !== requestId) }
        : r,
    )

    return ok()
  },
  agentSnoozeDecision: async (id, requestId, _team, until) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === id
        ? {
            ...r,
            inputRequests: r.inputRequests?.map((q) =>
              q.id === requestId ? { ...q, snoozedUntil: until } : q,
            ),
          }
        : r,
    )

    return ok()
  },
  agentAnswerDecision: async (id, requestId) => {
    chatStore.conversations = chatStore.conversations.map((r) =>
      r.sessionId === id
        ? { ...r, inputRequests: r.inputRequests?.filter((q) => q.id !== requestId) }
        : r,
    )

    return ok()
  },
  agentPostChannelMessage: async (_channel, _team, text, id) => {
    posts.push(message(id, 'user', text))

    return ok()
  },
  agentGetConversationMessages: async () => ({ messages: [], hasMore: false, nextCursor: null }),
}
