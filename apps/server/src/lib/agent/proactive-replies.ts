import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { liveChief } from './chief-store'
import { fromOwner } from './db/channel-notes'
import { postText } from './db/channels'
import { agentMessages } from './db/shared'
import { mappedItems } from './proactive-actions'
import {
  choiceLabel,
  clarify,
  describe,
  selectReference,
  matchTopic,
  mentions,
  requestKey,
  unavailable,
} from './proactive-references'
import { occurrenceId } from './proactive-store'

import type { Audience } from './chief-store'
import type { AgentMessage } from './db/shared'
import type { BriefingRequest, Item } from './proactive-references'
import type { ThreadActor } from './thread-bridge'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type { BriefingRequest } from './proactive-references'

async function visibleItems(scope: Audience, channel: string, messageId: string) {
  return mappedItems(scope, channel, messageId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'briefing_unavailable') return [null]
    throw error
  })
}

/** Select from actual, earlier DM messages. A quote's text is never a lookup key. */
export async function briefingReply(scope: Audience, chiefId: string, post: AgentMessage) {
  if (!fromOwner(post.metadata, scope.ownerId)) return
  const binding = await liveChief(scope)

  if (binding?.dm.sessionId !== post.sessionId || binding.bot.sessionId !== chiefId) return
  const explicit = post.metadata?.replyTo?.id

  if (explicit && !explicit.startsWith('briefing-')) return
  const recent = await agentMessages()
    .find(
      {
        sessionId: post.sessionId,
        userId: scope.ownerId,
        index: { $lt: post.index },
        ...(explicit ? { messageId: explicit } : {}),
      },
      { projection: { messageId: 1, index: 1 } },
    )
    .sort({ index: -1 })
    .limit(explicit ? 1 : 30)
    .toArray()
  const briefings = recent.filter((row) => row.messageId.startsWith('briefing-')).slice(0, 6)

  if (!briefings.length) return explicit ? describe(post.sessionId, post.messageId, []) : undefined
  const pages = await Promise.all(
    briefings.map((row) => visibleItems(scope, post.sessionId, row.messageId)),
  )

  return selectReference(
    post.sessionId,
    post.messageId,
    postText(post.parts),
    Boolean(explicit),
    pages,
  )
}

async function recheck(scope: Audience, channel: string, request: BriefingRequest) {
  const pages = new Map<string, Awaited<ReturnType<typeof mappedItems>>>()
  const items: Item[] = []

  for (const ref of request.references) {
    if (!pages.has(ref.messageId))
      pages.set(ref.messageId, await visibleItems(scope, channel, ref.messageId))
    const item = pages.get(ref.messageId)?.find((row) => row?.row._id === ref.reportId)

    if (item) items.push(item)
  }

  return items
}

/** Resolving one ambiguous follow-up never authorizes another post in the same wake. */
export async function briefingContext(
  scope: Audience,
  chiefId: string,
  channel: string,
  postIds: string[],
  answers: BriefingRequest[] = [],
) {
  const posts = await agentMessages()
    .find({
      sessionId: channel,
      userId: scope.ownerId,
      messageId: { $in: [...postIds, ...answers.map((answer) => answer.postId)] },
    })
    .sort({ index: 1 })
    .toArray()
  const requests: BriefingRequest[] = []
  const prompts = []

  for (const post of posts) {
    if (!fromOwner(post.metadata, scope.ownerId)) continue
    const answer = answers.find((item) => item.postId === post.messageId)
    const reply = answer
      ? describe(channel, post.messageId, await recheck(scope, channel, answer), answer.needsChoice)
      : await briefingReply(scope, chiefId, post)

    if (!reply) continue
    const { request, ...prompt } = reply

    requests.push(request)
    prompts.push({ postIndex: post.index, ...prompt })
  }

  return {
    requests,
    prompt: prompts.length
      ? `Private briefing follow-up context for this turn only:\n${JSON.stringify(prompts)}`
      : undefined,
  }
}

/** Bind a card to the specific owner post. Store only references, never its text or answers. */
export const briefingQuestions = () =>
  db().collection<
    Audience & {
      _id: string
      channel: string
      chiefId: string
      request: BriefingRequest
      choices: { digest: string; reportId: string }[]
    }
  >('agent_proactive_questions')

export async function rememberBriefingQuestion(
  ctx: PreviewToolContext,
  id: string,
  options?: string[],
) {
  const channel = ctx.activeChannelId

  if (!channel || ctx.sharedChannel || !ctx.turnKey || !options?.length) return
  const scope = { ownerId: ctx.userId, teamId: ctx.teamId }
  const binding = await liveChief(scope)
  const current = binding?.bot.claudeCodePreviewContext

  if (
    binding?.dm.sessionId !== channel ||
    binding.bot.sessionId !== ctx.sessionId ||
    current?.activeTurnKey !== ctx.turnKey
  )
    return
  const matching = []

  for (const request of current.briefingRequests ?? []) {
    if (!request.needsChoice) continue
    const items = await recheck(scope, channel, request)
    const choices: Item[] = items.filter((item) => options.includes(choiceLabel(item)))

    if (options.every((option) => choices.some((item) => choiceLabel(item) === option)))
      matching.push({
        request,
        choices: choices.map((item) => ({
          digest: occurrenceId(choiceLabel(item)),
          reportId: item.row._id,
        })),
      })
  }
  const [match] = matching

  if (!match || matching.length !== 1) return
  const _id = occurrenceId(channel, ctx.sessionId, id)

  await briefingQuestions().updateOne(
    { _id },
    {
      $setOnInsert: {
        _id,
        ...scope,
        channel,
        chiefId: ctx.sessionId,
        ...match,
      },
    },
    { upsert: true },
  )
}

export async function clarifiedBriefing(
  scope: Audience,
  chiefId: string,
  channel: string,
  id: string,
  text: string,
) {
  const question = await briefingQuestions().findOne({
    _id: occurrenceId(channel, chiefId, id),
    ...scope,
    channel,
    chiefId,
  })

  if (!question) return
  const items = await recheck(scope, channel, question.request)
  const selection = question.choices.filter((option) => option.digest === occurrenceId(text))

  if (selection.length) {
    const chosen = items.filter((item) =>
      selection.some((option) => option.reportId === item.row._id),
    )

    if (selection.length !== 1) return question.request

    return describe(channel, question.request.postId, chosen).request
  }
  // A written answer cannot be disambiguated by losing a source.
  if (items.length !== question.request.references.length) return question.request
  const named = items.filter((item) => mentions(text, item.bot.title.trim()))
  const topic = matchTopic(named.length ? named : items, text)
  const matches = topic.length ? topic : named

  // Revoking one source never changes an unresolved choice into consent for the other.
  if (matches.length !== 1) return question.request

  return describe(channel, question.request.postId, matches).request
}

/** Never infer the requesting post from a read cursor, including a held attachment page. */
export async function briefingAssignment(
  actor: ThreadActor,
  workerBotId: string,
  channels: string[],
  requestId?: string,
) {
  const scope = { ownerId: actor.userId, teamId: actor.teamId }
  const binding = await liveChief(scope)
  const channel = binding?.dm.sessionId

  if (!binding || !channel || binding.bot.sessionId !== actor.sessionId)
    throw new Error(unavailable)
  const context = binding.bot.claudeCodePreviewContext

  if (!channels.includes(channel) && context?.activeChannelId !== channel) {
    if (channels.length || context?.activeChannelId || requestId?.startsWith('briefing-'))
      throw new Error(unavailable)

    return
  }
  if (
    !actor.turnKey ||
    context?.activeTurnKey !== actor.turnKey ||
    context.activeChannelId !== channel ||
    channels.length !== 1 ||
    channels[0] !== channel ||
    !context.briefingPostIds?.length
  )
    throw new Error(unavailable)
  const requests = context.briefingRequests ?? []

  if (!requests.length) {
    if (requestId?.startsWith('briefing-')) throw new Error(unavailable)

    return
  }
  const request =
    requests.find((row) => requestKey(channel, row.postId) === requestId) ??
    (!requestId?.startsWith('briefing-') &&
    context.briefingPostIds.length === 1 &&
    requests.length === 1
      ? requests[0]
      : undefined)

  if (!request || request.needsChoice) throw new Error(clarify)
  if (!context.briefingPostIds.includes(request.postId) || request.references.length !== 1)
    throw new Error(unavailable)
  const post = await agentMessages().findOne({
    userId: scope.ownerId,
    sessionId: channel,
    messageId: request.postId,
  })

  if (!post || !fromOwner(post.metadata, scope.ownerId)) throw new Error(unavailable)
  const [source] = await recheck(scope, channel, request)

  if (!source || source.self || source.bot.sessionId !== workerBotId) throw new Error(unavailable)

  return { requestId: requestKey(channel, post.messageId), requestingMessageId: post.messageId }
}
