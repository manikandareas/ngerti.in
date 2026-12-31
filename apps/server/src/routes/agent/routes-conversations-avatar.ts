import { createHash, randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  BOT_AVATAR_BACKGROUNDS,
  botAvatarSchema,
  botAvatarPatchSchema,
  derivedAvatar,
} from '@/lib/agent/bot-avatars'
import { startBotOnboarding } from '@/lib/agent/bot-onboarding'
import { currentBotInstructions } from '@/lib/agent/bot-starters'
import { createBot } from '@/lib/agent/bots'
import { setChiefOfStaff } from '@/lib/agent/chief-setup'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import {
  claimBotAvatar,
  getReadableConversation,
  setConversationAvatar,
  updateBotSelf,
} from '@/lib/agent/db'
import { changeChiefFirst } from '@/lib/agent/db/archive'
import { leaveChats } from '@/lib/agent/db/bot-membership'
import { systemSender } from '@/lib/agent/message-metadata'
import { delegationThreadId } from '@/lib/agent/thread-delegation'
import {
  validateRequestedAgentRuntime,
  validateRequestedRuntimeId,
} from '@/lib/claude-code-preview/runtime-routing'
import { AppError } from '@/lib/errors'
import { pruneAvatars, storeAvatar } from '@/lib/identity/avatar-upload'
import { offerSelection, selectManagedOffer } from '@/lib/managed-ai/first-chat'
import { logError } from '@/lib/observability'
import { avatarBodyLimit } from '@/routes/auth'

import { resolveBotAccount } from './bot-account'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

const avatarBody = z
  .object({
    // A versioned pixel recipe (legacy catalog names are also accepted); null makes a Task.
    avatar: botAvatarPatchSchema.nullable(),
    // The tint the face sits on; left out, the Bot keeps the one it has.
    background: z.enum(BOT_AVATAR_BACKGROUNDS).optional(),
    teamId: z.string().optional(),
  })
  .strict()

// Only POST .../bot can promote a Task. This route edits or removes an existing Bot’s face.
agent.patch('/conversations/:sessionId/avatar', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const body = avatarBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Unknown avatar')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation || conversation.userId !== userId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  const { avatar, background } = body.data

  if (avatar === null && conversation.isChiefOfStaff) throw changeChiefFirst()
  if (!(await setConversationAvatar(sessionId, avatar, userId, background))) {
    if (body.data.avatar !== null && !conversation.avatar)
      throw new AppError(400, 'invalid_request', 'Only a Bot has a face to change')
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  if (avatar && conversation.isChiefOfStaff) {
    const { syncChiefProfile } = await import('@/lib/agent/chief-store')

    await syncChiefProfile(userId, sessionId)
  }
  // A photo the Bot wore until now is no longer its face.
  if (conversation._id) await pruneAvatars(conversation._id.toHexString())
  // A Task is never in a chat.
  if (body.data.avatar === null) await leaveChats(sessionId)

  return c.json({ avatar, ...(background ? { background } : {}) })
})

// The owner gives a Bot a photo for a face. Like the PATCH above, it never makes a Task a Bot.
agent.put('/conversations/:sessionId/avatar/image', avatarBodyLimit, async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation?._id || conversation.userId !== userId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (!conversation.avatar)
    throw new AppError(400, 'invalid_request', 'Only a Bot has a face to change')
  const botId = conversation._id.toHexString()
  const avatar = await storeAvatar(botId, new Uint8Array(await c.req.arrayBuffer()))

  if (!(await setConversationAvatar(sessionId, avatar, userId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await pruneAvatars(botId)

  return c.json({ avatar })
})

const createBotBody = z
  .object({
    teamId: z.string().optional(),
    onboarding: z.boolean().optional(),
    managedOffer: offerSelection.optional(),
    locale: z.string().min(2).max(35).optional(),
    title: z.string().trim().min(1).max(120).optional(),
    avatar: botAvatarSchema.optional(),
    background: z.enum(BOT_AVATAR_BACKGROUNDS).optional(),
    providerConnectionId: z.string().min(1).max(128).optional(),
    runtimeId: z.unknown().optional(),
    agentRuntime: z.unknown().optional(),
    runtimeLabel: z.string().max(200).optional(),
    timeZone: z.string().max(100).optional(),
  })
  .strict()

/** An Idempotency-Key names one Bot of this person in this team, so a retry finds that Bot. */
function botRequest(
  key: string | undefined,
  userId: string,
  teamId: string,
  body: z.infer<typeof createBotBody>,
) {
  if (key === undefined) return
  if (!/^[a-zA-Z0-9._:-]{1,128}$/.test(key))
    throw new AppError(400, 'invalid_request', 'Invalid Idempotency-Key')
  const payload = JSON.stringify({ ...body, teamId: undefined })

  return {
    sessionId: delegationThreadId({ userId, teamId, sessionId: 'new_bot', locale: 'en' }, key),
    botCreation: {
      requestId: key,
      payloadHash: createHash('sha256').update(payload).digest('hex'),
    },
  }
}

agent.post('/bots', async (c) => {
  const body = createBotBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid Bot request')
  const { runtimeId, agentRuntime, runtimeLabel } = body.data

  validateRequestedRuntimeId(runtimeId)
  validateRequestedAgentRuntime(agentRuntime)
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  const userId = c.get('userId')
  const id = body.data.providerConnectionId

  if (
    body.data.managedOffer &&
    (!c.get('sessionId') || id || runtimeId || agentRuntime || runtimeLabel || body.data.onboarding)
  )
    throw new AppError(400, 'invalid_request', 'Choose only Ngertiin AI for this Bot.')
  const managedOffer = body.data.managedOffer
    ? await selectManagedOffer({ ownerId: userId, teamId }, body.data.managedOffer)
    : undefined

  if (id && !runtimeId)
    throw new AppError(400, 'invalid_request', 'Choose a computer for this account.')
  const placement =
    id && runtimeId
      ? await resolveBotAccount({ ownerId: userId, teamId }, runtimeId, id)
      : { agentRuntime, runtimeId, runtimeLabel }
  const request = botRequest(c.req.header('Idempotency-Key'), userId, teamId, body.data)

  return c.json(
    // A Bot works on its own, so it starts in full access, as a new chat would set it.
    await createBot(
      userId,
      teamId,
      true,
      {
        source: { via: 'new_bot' },
        onboarding: body.data.onboarding,
        managedOffer,
        locale: body.data.locale,
        title: body.data.title,
        avatar: body.data.avatar,
        background: body.data.background,
        botCreation: request?.botCreation,
        ...placement,
        timeZone: body.data.timeZone,
      },
      request?.sessionId,
    ),
    201,
  )
})

agent.patch('/conversations/:sessionId/chief-of-staff', async (c) => {
  if (!c.get('sessionId'))
    throw new AppError(403, 'forbidden', 'Only a signed-in person can change Chief of Staff.')
  const body = z
    .object({ expectedChiefRevision: z.number().int().nonnegative() })
    .strict()
    .safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid Chief of Staff setting')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

  return c.json(
    await setChiefOfStaff(
      c.get('userId'),
      teamId,
      c.req.param('sessionId'),
      body.data.expectedChiefRevision,
    ),
  )
})

// A signed-in owner may edit the Bot's own standing instructions. This is not
// team policy and never changes its onboarding state, credentials or permissions.
agent.patch('/conversations/:sessionId/bot-instructions', async (c) => {
  if (!c.get('sessionId'))
    throw new AppError(403, 'forbidden', 'Only a signed-in person can edit Bot instructions.')
  const body = z
    .object({ instructions: z.string().trim().max(8000) })
    .strict()
    .safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid Bot instructions')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')
  if (
    !(await updateBotSelf(c.req.param('sessionId'), c.get('userId'), teamId, {
      instructions: body.data.instructions,
    }))
  )
    throw new AppError(404, 'not_found', 'Bot not found')

  return c.json({ instructions: currentBotInstructions(body.data.instructions) })
})

const MAKE_BOT_PROMPT =
  'This conversation is now a Bot: a persistent agent with its own name, face and standing instructions. ' +
  'From the conversation so far, choose a short name for yourself and write the instructions you should keep following, ' +
  'then save both with the `update_self` tool. Reply with one line saying who you are now.'

// "Make this a Bot": a top-level Task gets the face its id derives, so it is a Bot at
// once, and is asked to name and describe itself with `update_self`.
agent.post('/conversations/:sessionId/bot', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const conversation = await getReadableConversation(sessionId, userId, teamId)

  if (!conversation || conversation.userId !== userId || conversation.kind === 'channel' || !teamId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  if (conversation.avatar) return c.json({ avatar: conversation.avatar })
  // A sub-task stays its parent's: as a Bot it would show both there and in Bots.
  if (conversation.parentSessionId)
    throw new AppError(400, 'invalid_request', 'A sub-task cannot become a Bot')
  const avatar = derivedAvatar(sessionId)

  // A second click that lost the race finds the face set: nothing more to do.
  if (!(await claimBotAvatar(sessionId, avatar, userId))) {
    const current = await getReadableConversation(sessionId, userId, teamId)

    return c.json({ avatar: current?.avatar ?? avatar })
  }
  // Runs or queues as its own turn; the reply streams to whoever watches. Both
  // the hand-off and the turn itself report a failure here, not as unhandled.
  void startConversationTurn(
    {
      userId,
      teamId,
      targetSessionId: sessionId,
      messageId: randomUUID(),
      locale: conversation.metadata?.locale ?? 'en-US',
    },
    { ...conversation, avatar },
    MAKE_BOT_PROMPT,
    'agent.resource',
    systemSender('ngertiin:make-bot', 'Ngertiin'),
  )
    .then(({ run }) => run)
    .catch((error: unknown) => {
      logError('agent.make_bot.turn_failed', error)
    })

  return c.json({ avatar })
})

const onboardingBody = z.object({ channelId: z.string().uuid() }).strict()

agent.post('/conversations/:sessionId/bot-onboarding', async (c) => {
  const body = onboardingBody.safeParse(await c.req.json().catch(() => ({})))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid Bot chat')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required')

  return c.json(
    await startBotOnboarding(
      c.get('userId'),
      teamId,
      c.req.param('sessionId'),
      body.data.channelId,
    ),
  )
})
