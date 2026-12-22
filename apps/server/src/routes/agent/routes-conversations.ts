import { resolveConversationAccess } from '@/lib/agent/devices/conversation-computer'
import './routes-conversation-runtime'
import './routes-conversation-messages'
import './routes-message-edit'
import './routes-message-retract'

import {
  credentialSource,
  getConversationMessages,
  getConversationWithMessages,
  getConversations,
  getReadableConversation,
} from '@/lib/agent/db'
import { channelFacesField } from '@/lib/agent/channel-faces'
import { recheckLinkedResources } from '@/lib/agent/resource-recheck'
import { runChannels } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { liveAttachment } from '@/lib/agent/db/shared'
import { projectId as projectIdSchema } from '@/lib/agent/projects/contracts'
import { requireProject } from '@/lib/agent/projects/store'
import { withCurrentAgentNames } from '@/lib/agent/sender-names'
import { withRunChannels } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import { readRuntimeStates } from '@/lib/claude-code-preview/runtime-state-store'
import { withSessionDesktops } from '@/lib/claude-code-preview/session-desktops'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { isTeamIdShape } from '@/lib/team-id'

import { serializeTimelineEvents, timelineEventUserIds } from './conversation-timeline'
import { buildConversationOwnerMap, serializeConversationForViewer } from './conversation-view'
import { parseArchivedParam, parseSortParam } from './conversations-list-params'
import { restingRuntimeState, serializeConversationList } from './conversations-list-view'
import { parseTriggerIdsParam } from './conversations-trigger-param'
import { answeringIds } from './decision-reply'
import { serializeMessageDoc } from './errors'
import { messageWindow } from './message-window'
import { agent } from './router'
import { getLocalActiveAgentRun } from './run-registry'
import { conversationSettingsLines, settingsUserIds } from './settings-history-view'
import { normalizeOptionalTeamId, readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

agent.get('/conversations', async (c) => {
  const userId = c.get('userId')
  const limitParam = c.req.query('limit')
  const cursor = c.req.query('cursor') ?? undefined
  // Listing is team-scoped, always. A missing or unverifiable teamId is an
  // error, never a wider default: both used to degrade into the viewer's chats
  // across every team — a list that looked right and silently crossed the team
  // boundary the caller believed it was inside.
  const requestedTeamId = normalizeOptionalTeamId(c.req.query('teamId'))

  if (!requestedTeamId) {
    throw new AppError(400, 'invalid_request', 'teamId is required')
  }
  // A malformed id is a bad request, not a denied one — 403 on `teamId=garbage`
  // reads as "this team exists and you can't have it".
  if (!isTeamIdShape(requestedTeamId)) {
    throw new AppError(400, 'invalid_request', 'teamId must be a valid team id')
  }
  const teamId = await resolveVerifiedTeamId(c, requestedTeamId)

  if (!teamId) {
    throw new AppError(403, 'forbidden', 'You are not a member of this team')
  }
  // Batch only the initial pages. Each cursor is scoped to its original listing.
  if (c.req.query('sidebar') === 'true') {
    const listings = [
      { scope: 'mine', channels: false },
      { scope: 'shared', channels: false },
      { scope: 'mine', channels: true },
      { scope: 'shared', channels: true },
    ] as const
    const pages = await Promise.all(
      listings.map((listing) =>
        getConversations(userId, {
          ...listing,
          teamId,
          limit: 100,
          sort: 'activity',
          archived: 'exclude',
        }),
      ),
    )
    // The sidebar consumes every page and does not use off-page parents.
    const conversations = pages.flatMap((page) => page.conversations)
    for (const conversation of conversations)
      void recheckLinkedResources(conversation).catch(() => null)
    const rows = await serializeConversationList(conversations, c.get('user'), teamId)
    let offset = 0

    return c.json({
      pages: pages.map(({ conversations, nextCursor, hasMore }) => {
        const start = offset
        offset += conversations.length
        return { conversations: rows.slice(start, offset), nextCursor, hasMore }
      }),
    })
  }
  // `scope` only matters when teamId is present — see getConversations. We
  // accept it unconditionally so the desktop doesn't have to special-case the
  // personal feed; the db layer ignores it there.
  const scopeParam = c.req.query('scope')

  if (
    scopeParam != null &&
    scopeParam !== 'mine' &&
    scopeParam !== 'team' &&
    scopeParam !== 'shared'
  ) {
    throw new AppError(400, 'invalid_request', "scope must be 'mine', 'team' or 'shared'")
  }
  const scope = scopeParam ?? undefined
  // Optional single-member filter for the Chats reader. Only narrows team
  // scope — in 'mine' the viewer is already the only owner — and it grants
  // nothing new: team scope lists every member's conversations already.
  const ownerId = c.req.query('ownerId')?.trim() || undefined

  // User ids share the team id's 24-hex ObjectId shape.
  if (ownerId && !isTeamIdShape(ownerId)) {
    throw new AppError(400, 'invalid_request', 'ownerId must be a valid user id')
  }
  // Optional title/first-message substring filter for the history page.
  // Capped so a client can't submit an unbounded regex source string.
  const search = c.req.query('search')?.trim().slice(0, 200) || undefined
  const projectId = c.req.query('projectId')

  if (projectId !== undefined) {
    if (
      !projectIdSchema.safeParse(projectId).success ||
      (scope && scope !== 'mine') ||
      (ownerId && ownerId !== userId)
    )
      throw new AppError(400, 'invalid_request', 'Choose one of your projects.')
    await requireProject({ teamId, ownerId: userId }, projectId)
  }
  const archived = parseArchivedParam(c.req.query('archived'))
  const sort = parseSortParam(c.req.query('sort'), archived)
  // Present = one trigger's (or one Watch group's) run history; absent = Chats,
  // which excludes trigger runs. See conversations-trigger-param.ts.
  const triggerIds = parseTriggerIdsParam(c.req.query('triggerId'))
  let limit: number | undefined

  if (limitParam != null) {
    const parsed = Number(limitParam)

    if (!Number.isFinite(parsed)) {
      throw new AppError(400, 'invalid_request', 'limit must be a number')
    }
    limit = Math.max(1, Math.min(100, Math.trunc(parsed)))
  }
  const result = await getConversations(userId, {
    limit,
    cursor,
    teamId,
    scope,
    ownerId,
    search,
    projectId,
    archived,
    sort,
    ...(triggerIds ? { triggerIds } : {}),
    ...(c.req.query('pendingDecision') === 'true' ? { pendingDecision: true } : {}),
    ...(c.req.query('includeOnboarding') === 'true' ? { includeOnboarding: true } : {}),
    ...(c.req.query('kind') === 'channel' ? { channels: true } : {}),
    // The Bots page lists every Bot, not only those on a loaded history page (#1741).
    ...(c.req.query('bots') === 'true' ? { bots: true } : {}),
    withParents: !projectId,
  })

  // Sidebar tags catch up too; a repository outside the linked installation sends no webhooks.
  for (const conversation of result.conversations)
    void recheckLinkedResources(conversation).catch(() => null)
  const rows = await serializeConversationList(
    [...result.conversations, ...result.parents],
    c.get('user'),
    teamId,
  )

  // `parents`: the page's threads' parents that sit on another page, so a
  // client that pages can nest them now. Clients that load every page ignore it.
  return c.json({
    ...result,
    conversations: rows.slice(0, result.conversations.length),
    parents: rows.slice(result.conversations.length),
  })
})

/** The chats a client opened recently, by id. One it may no longer read is left out. */
agent.get('/conversations/recent', async (c) => {
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'You are not a member of this team')
  const ids = [...new Set((c.req.query('ids') ?? '').split(',').filter(Boolean))]

  if (ids.length > 20) throw new AppError(400, 'invalid_request', 'ids must list at most 20 chats')
  const readable = await Promise.all(
    ids.map((id) => getReadableConversation(id, c.get('userId'), teamId)),
  )

  return c.json({
    conversations: await serializeConversationList(
      readable.filter((conversation) => conversation !== null),
      c.get('user'),
      teamId,
    ),
  })
})

agent.get('/conversations/:sessionId', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  // Opt-in transcript truncation: `?tail=N` returns only the last N messages, plus
  // `messagesFirstIndex` so the client can page backwards. Omitting it keeps the
  // full transcript for existing consumers (fork, old clients).
  const tailRaw = c.req.query('tail')
  const tail = tailRaw !== undefined ? Number.parseInt(tailRaw, 10) : undefined

  if (tailRaw !== undefined && (!Number.isInteger(tail) || tail! < 1 || tail! > 1000)) {
    throw new AppError(400, 'invalid_request', 'tail must be an integer between 1 and 1000')
  }
  // `messages=omit`: a status read (desktop polls one every few seconds) that
  // uses none of the messages.
  const bounded = tail !== undefined && c.req.query('window') === '1'
  const result = await getConversationWithMessages(sessionId, userId, teamId, {
    tail: c.req.query('messages') === 'omit' ? 0 : tail,
    maxBytes: bounded ? 2 * 1024 * 1024 : undefined,
  })

  if (!result) {
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  const liveRun =
    getLocalActiveAgentRun(result.conversation.userId, sessionId) ??
    (await getActiveAgentRunForSession(result.conversation.userId, sessionId))
  const transportRun = liveRun?.deferredHeartbeat ? null : liveRun
  // Opening a chat (`runtimeState=omit`) probes the runtime only to confirm a run.
  const probe = transportRun || c.req.query('runtimeState') !== 'omit'
  const probed = probe ? await conversationExecutionState(result.conversation) : undefined
  const { teamId: conversationTeamId } = result.conversation
  const openabSessionId = liveAttachment(result.conversation)?.openabSessionId
  // An unreachable runtime answers the way the list does, never "disconnected":
  // whether its Box is online is the agent's own status, not this session's.
  // A runtime still saying active once its run ended answers as resting, as the list does.
  const resting =
    probed && probed.state !== 'disconnected' && (probed.state !== 'active' || transportRun)
      ? probed
      : await withSessionDesktops(
          restingRuntimeState(
            conversationTeamId && openabSessionId
              ? (await readRuntimeStates(conversationTeamId, [openabSessionId]))[0]
              : null,
            Boolean(transportRun),
          ),
          result.conversation,
        )
  const runtimeState = withRunChannels(resting, {
    channelIds: transportRun
      ? await runChannels({ ...result.conversation, streamId: transportRun.streamId })
      : [],
  })
  const activeRun = runtimeState.state === 'active' ? transportRun : null
  const startedAtMs = activeRun?.startedAt ? Number(activeRun.startedAt) : NaN
  const viewer = c.get('user')
  const ownerById = await buildConversationOwnerMap(teamId, [
    result.conversation.userId,
    ...timelineEventUserIds(result.conversation.timelineEvents),
    ...settingsUserIds(result.conversation.settingsHistory),
  ])
  const settingsLines = await conversationSettingsLines(result.conversation, ownerById)
  let slackThreadLookupFailed = false
  const slackThreadRecord = await getSlackAgentThreadBySessionId(sessionId).catch(
    (err: unknown) => {
      slackThreadLookupFailed = true
      logError('agent.conversation.slack_enrichment.error', err, {
        user_id: result.conversation.userId,
        session_id: sessionId,
        team_id: teamId,
      })

      return null
    },
  )
  // A Task under a Bot shows the Bot's selection, the one it uses.
  const source = await credentialSource(result.conversation)
  const inherited = source.sessionId !== sessionId

  if (inherited) result.conversation.credentialAccess = source.credentialAccess
  const conversationForViewer = serializeConversationForViewer(
    result.conversation,
    viewer,
    ownerById,
    slackThreadRecord,
    await resolveConversationAccess(result.conversation, viewer.id),
    await answeringIds(result.conversation),
  )

  const messages = (await withCurrentAgentNames(result.messages, teamId)).map(serializeMessageDoc)
  // Absolute stored index keeps the previous-page cursor even for a bounded window.
  const baseIndex = result.messages[0]?.index ?? 0

  return c.json({
    ...conversationForViewer,
    ...(inherited ? { credentialSource: { sessionId: source.sessionId } } : {}),
    ...(await channelFacesField(result.conversation, viewer.id, ownerById)),
    // A failed historical binding lookup still fails closed to protect transcript history.
    readOnly: slackThreadLookupFailed ? true : conversationForViewer.readOnly,
    slackThread: null,
    ...(bounded && c.req.query('messages') !== 'omit'
      ? messageWindow(messages, baseIndex, c.req.query('knownMessages'))
      : { messages, messagesFirstIndex: baseIndex }),
    transcriptUpdatedAt: result.conversation.transcriptUpdatedAt?.toISOString() ?? null,
    // Settings changes live apart from the capped timeline, so none is ever evicted.
    timelineEvents: [
      ...serializeTimelineEvents(result.conversation.timelineEvents, ownerById),
      ...settingsLines,
    ].sort((a, b) => a.at.localeCompare(b.at)),
    runtimeState,
    promptSuggestion: result.conversation.claudeCodePreviewContext?.promptSuggestion || null,
    activeRun: activeRun
      ? {
          streamId: activeRun.streamId,
          startedAt: Number.isFinite(startedAtMs)
            ? new Date(startedAtMs).toISOString()
            : activeRun.startedAt,
        }
      : null,
  })
})
