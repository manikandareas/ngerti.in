import { importInChunks } from '../host/agent/transcript-import.ts'
import { storedMessageCountFromDetails, windowTranscript } from '../host/agent/transcript-window.ts'

import { parseAtlasError } from './api/errors.ts'
import { request, withQuery } from './workspace-request.ts'

const at = (id: string, suffix = '') => `/agent/conversations/${encodeURIComponent(id)}${suffix}`
const inTeam = (path: string, teamId?: string) => withQuery(path, { teamId })
const triggerPath = (id: string) => `/agent/triggers/${encodeURIComponent(id)}`

export const workspaceAgent = {
  agentGetAutoModeBypass: (sessionId) =>
    request(withQuery('/agent/auto-mode/bypass', { sessionId })),
  agentSetAutoModeBypass: (sessionId, bypass) =>
    request('/agent/auto-mode/bypass', 'PUT', { sessionId, bypass }),
  agentCreateChannel: (teamId, group) =>
    request(inTeam('/agent/channels', teamId), 'POST', group ? { group } : {}),
  agentCreateBot: (teamId, bot = {}) => request(inTeam('/agent/bots', teamId), 'POST', bot),
  agentSetGroupLead: (id, teamId, leadAgentSessionId) =>
    request(inTeam(at(id, '/lead'), teamId), 'PATCH', { leadAgentSessionId }),
  agentSetChiefOfStaff: (id, teamId, expectedChiefRevision) =>
    request(inTeam(at(id, '/chief-of-staff'), teamId), 'PATCH', { expectedChiefRevision }),
  agentStartBotOnboarding: (id, teamId, channelId) =>
    request(inTeam(at(id, '/bot-onboarding'), teamId), 'POST', { channelId }),
  agentMakeBot: (id, teamId) => request(inTeam(at(id, '/bot'), teamId), 'POST', {}),
  agentListChannelMentions: (teamId) => request(inTeam('/agent/channels/mentions', teamId)),
  agentListChannelAgents: (id, teamId) => request(inTeam(at(id, '/agents'), teamId)),
  agentAddChannelAgent: (id, teamId, sessionId) =>
    request(inTeam(at(id, '/agents'), teamId), 'POST', { sessionId }),
  agentRemoveChannelAgent: (id, teamId, sessionId) =>
    request(inTeam(at(id, `/agents/${encodeURIComponent(sessionId)}`), teamId), 'DELETE'),
  agentWakeChannelAgent: (id, teamId, sessionId) =>
    request(inTeam(at(id, `/agents/${encodeURIComponent(sessionId)}/wake`), teamId), 'POST'),
  agentPostChannelMessage: (
    ...[channelId, teamId, text, id, upload, mentions, replyTo, managedSelectionId, workId]
  ) =>
    request(inTeam(at(channelId, '/channel-messages'), teamId), 'POST', {
      text,
      id,
      ...(upload ? { upload } : {}),
      ...(mentions?.length ? { mentions } : {}),
      ...(replyTo ? { replyTo } : {}),
      ...(workId ? { workId } : {}),
      ...(managedSelectionId ? { managedSelectionId } : {}),
    }),
  agentSidebarPages: (teamId, signal) =>
    request(
      withQuery('/agent/conversations', {
        teamId,
        sidebar: 'true',
        scope: 'mine',
        archived: 'exclude',
        sort: 'activity',
        limit: 100,
      }),
      'GET',
      undefined,
      30_000,
      signal,
    ),
  agentListConversations: (teamId, options) => {
    const { triggerIds, ...query } = options ?? {}

    return request(
      withQuery('/agent/conversations', { teamId, ...query, triggerId: triggerIds?.join(',') }),
    )
  },
  agentGetRecentConversations: (teamId, ids) =>
    request(withQuery('/agent/conversations/recent', { teamId, ids: ids.join(',') })),
  agentGetConversation: (id, teamId, options) => request(withQuery(at(id), { teamId, ...options })),
  agentDeleteConversation: async (id, teamId) => {
    await request(inTeam(at(id), teamId), 'DELETE')
  },
  agentSendMessageFeedback: async ({ sessionId, messageId, rating, comment, teamId }) => {
    await request(
      inTeam(at(sessionId, `/messages/${encodeURIComponent(messageId)}/feedback`), teamId),
      'POST',
      {
        rating,
        ...(comment ? { comment } : {}),
      },
    )
  },
  agentGetConversationFileSource: (id, teamId, messageId) =>
    request(withQuery(at(id, '/file-source'), { teamId, messageId })),
  agentGetConversationMessages: (id, options, teamId) =>
    request(withQuery(at(id, '/messages'), { teamId, ...options })),
  agentSyncConversationTranscript: async ({ sessionId, teamId, messages, baseIndex, ...data }) => {
    const path = inTeam(at(sessionId, '/transcript'), teamId)
    const put = (chunk: typeof messages, offset: number | undefined) =>
      request<{ skipped?: string; messageCount?: number }>(path, 'PUT', {
        ...data,
        messages: chunk,
        baseIndex: offset && offset > 0 ? offset : undefined,
      })

    if (data.import) return importInChunks(messages, put)
    const tail = windowTranscript(messages, baseIndex)

    try {
      await put(tail.messages, tail.baseIndex)
    } catch (error) {
      const failure = parseAtlasError(error)
      const storedCount =
        failure.code === 'transcript_out_of_sync'
          ? storedMessageCountFromDetails(failure.details)
          : undefined

      if (storedCount === undefined) throw error
      await put(tail.messages, storedCount)
    }
  },
  agentRecordFork: (id, forkSessionId, teamId) =>
    request(inTeam(at(id, '/forks'), teamId), 'POST', { forkSessionId }),
  agentRecordEditFork: (id, forkSessionId, teamId) =>
    request(inTeam(at(id, '/edit-forks'), teamId), 'POST', { forkSessionId }),
  agentUnlinkConversationParent: (id, teamId) =>
    request(inTeam(at(id, '/parent'), teamId), 'DELETE'),
  agentSetConversationWatched: (id, watching, teamId) =>
    request(inTeam(at(id, '/watch'), teamId), watching ? 'PUT' : 'DELETE'),
  agentCancelRuntime: (id, teamId) =>
    request(inTeam(at(id, '/cancel-runtime'), teamId), 'POST', {}),
  agentRetractMessage: (id, messageId, teamId) =>
    request(
      inTeam(at(id, `/messages/${encodeURIComponent(messageId)}/retract`), teamId),
      'POST',
      {},
      30_000,
    ),
  agentSteerConversation: (...[id, text, teamId, groupId, queuedId, requestId]) =>
    request(inTeam(at(id, '/steer'), teamId), 'POST', {
      text,
      ...(groupId ? { groupId } : {}),
      ...(requestId ? { requestId } : {}),
      ...(queuedId ? { queuedId } : {}),
    }),
  agentListQueue: (id, teamId) => request(inTeam(at(id, '/queue'), teamId)),
  agentUnqueueMessage: (id, messageId, teamId) =>
    request(inTeam(at(id, `/queue/${encodeURIComponent(messageId)}`), teamId), 'DELETE'),
  agentGetSessionConfig: (id, teamId) =>
    request(inTeam(at(id, '/model-config'), teamId), 'GET', undefined, 12_000),
  agentSetSessionConfig: (id, teamId, selection) =>
    request(inTeam(at(id, '/model-config'), teamId), 'PATCH', selection, 35_000),
  agentGetSessionResources: (id, teamId) =>
    request(inTeam(at(id, '/resources'), teamId), 'GET', undefined, 12_000),
  agentUnlinkSessionResource: (id, teamId, resourceId) =>
    request(
      inTeam(at(id, `/resources/${encodeURIComponent(resourceId)}`), teamId),
      'DELETE',
      undefined,
      12_000,
    ),
  agentGetConversationParticipants: (id, teamId) =>
    request(inTeam(at(id, '/participants'), teamId)),
  agentInviteConversationParticipants: (id, teamId, userIds, grantComputerUse) =>
    request(inTeam(at(id, '/participants'), teamId), 'POST', { userIds, grantComputerUse }),
  agentRemoveConversationParticipant: (id, teamId, userId) =>
    request(inTeam(at(id, `/participants/${encodeURIComponent(userId)}`), teamId), 'DELETE'),
  agentSetConversationGeneralAccess: (id, teamId, generalAccess) =>
    request(inTeam(at(id, '/access'), teamId), 'PATCH', { generalAccess }),
  agentRenameConversation: (id, title, teamId) =>
    request(inTeam(at(id, '/title'), teamId), 'PATCH', { title }),
  agentSetConversationAvatar: (id, avatar, teamId, background) =>
    request(inTeam(at(id, '/avatar'), teamId), 'PATCH', {
      avatar,
      ...(background ? { background } : {}),
    }),
  agentUploadConversationAvatar: (id, image, teamId) =>
    request(
      inTeam(at(id, '/avatar/image'), teamId),
      'PUT',
      new Blob([new Uint8Array(image)], { type: 'application/octet-stream' }),
    ),
  agentSetConversationArchived: (id, archived, teamId) =>
    request(inTeam(at(id, '/archive'), teamId), 'PATCH', { archived }),
  agentMarkConversationRead: (id, seq, teamId) =>
    request(inTeam(at(id, '/read'), teamId), 'POST', { seq }),
  agentGetCredentialOptions: (teamId) => request(inTeam('/agent/credential-options', teamId)),
  agentUpdateConversationCredentials: ({ sessionId, teamId, credentialAccess }) =>
    request(inTeam(at(sessionId, '/credentials'), teamId), 'PATCH', { teamId, credentialAccess }),
  agentCheckConversationMove: (sessionId, teamId, runtimeId) =>
    request(withQuery(at(sessionId, '/runtime-move'), { teamId, runtimeId })),
  agentMoveConversationRuntime: (
    ...[sessionId, teamId, runtimeId, grantComputerUse, projectMove, revision]
  ) =>
    request(
      inTeam(at(sessionId, '/runtime'), teamId),
      'POST',
      {
        runtimeId,
        mode: 'history',
        ...(revision ? { revision } : {}),
        ...(grantComputerUse ? { grantComputerUse } : {}),
        ...(projectMove ? { projectMove } : {}),
      },
      projectMove ? 120_000 : undefined,
    ),
  agentListPlans: (args) =>
    request(withQuery('/agent/plans', { ...args, mine: args.mine ? '1' : undefined })),
  agentGetPlan: (id, teamId) => request(inTeam(`/agent/plans/${encodeURIComponent(id)}`, teamId)),
  agentUpdatePlan: (id, patch, teamId) =>
    request(inTeam(`/agent/plans/${encodeURIComponent(id)}`, teamId), 'PATCH', patch),
  agentGetPlanApprovalPolicy: (teamId) => request(inTeam('/agent/plan-approval-policy', teamId)),
  agentUpdatePlanApprovalPolicy: (teamId, minimumOtherApprovals) =>
    request('/agent/plan-approval-policy', 'PUT', {
      teamId,
      requesterApprovalRequired: true,
      minimumOtherApprovals,
    }),
  agentListTriggers: (teamId, targetSessionId) =>
    request(withQuery('/agent/triggers', { teamId, targetSessionId })),
  agentGetTrigger: (id, teamId) => request(inTeam(triggerPath(id), teamId)),
  agentUpdateTrigger: (id, patch, teamId) =>
    request(inTeam(triggerPath(id), teamId), 'PATCH', patch),
  agentDeleteTrigger: (id, teamId) => request(inTeam(triggerPath(id), teamId), 'DELETE'),
  agentAnswerDecision: (id, requestId, teamId, answer) =>
    request(
      inTeam(at(id, `/decisions/${encodeURIComponent(requestId)}/answer`), teamId),
      'POST',
      answer,
      answer.skillInstall ? 120_000 : undefined,
    ),
  agentSnoozeDecision: (id, requestId, teamId, until) =>
    request(inTeam(at(id, `/decisions/${encodeURIComponent(requestId)}/snooze`), teamId), 'POST', {
      until,
    }),
  agentResolveDecision: (id, requestId, teamId, resolution = 'answered', reason) =>
    request(inTeam(at(id, `/decisions/${encodeURIComponent(requestId)}/resolve`), teamId), 'POST', {
      resolution,
      ...(reason ? { reason } : {}),
    }),
} satisfies Partial<Window['api']>
