import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { CHANNEL_DECISION_SENDER } from './db/channel-notes'
import { reopenInputRequest, resolveInputRequest } from './db/pending-decision'
import { recordInChannel, said } from './decision-channel-reply'
import { answerNotice, publicAnswer } from './decision-notice'
import { systemSender } from './message-metadata'
import { answerInputRequest } from './plan-decision'
import { answerTurnId } from './work-prompts'

import type { AgentConversation } from './db'
import type { InputRequest } from './db/pending-decision'
import type { Actor, DecisionAnswer } from './decision-channel-reply'
import type { Answerer } from './decision-notice'

export { answerLines, answerNotice } from './decision-notice'
export type { Answerer, Asker } from './decision-notice'

// A person answers an agent's question. The answer is not a message: the
// question is resolved, the person's reply is recorded where it was asked, and
// the asking agent is woken with the card and the answer, as a Trigger fire is.
export type { DecisionAnswer }

const SENDER = 'ngertiin:decision'

/**
 * Resolves an open question with a person's answer and wakes the agent that
 * asked it. A plan's question decides the plan, whose own decision wakes the
 * agent. Refused once the question is no longer open.
 */
export async function answerDecision(args: {
  conversation: AgentConversation
  requestId: string
  answer: DecisionAnswer
  actor: Actor
  teamId: string
}): Promise<void> {
  const { conversation, requestId, answer, actor, teamId } = args
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (request?.status !== 'open')
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  if (request.skillImport || answer.skillInstall) return decideInstallation(args, request)
  // A secret is typed in its masked card and a connection is made by selecting it: never as text here.
  // An integration question naming nothing to select, e.g. a service Ngertiin cannot connect, takes words.
  if (
    (request.category === 'integration' &&
      (Boolean(request.providers?.length) || Boolean(request.credentials?.length))) ||
    (request.category === 'credential' && !credentialStatusChoice(request, answer))
  )
    throw new AppError(400, 'decision_not_answerable', 'Answer this question in its own card')
  if (request.planId) {
    await answerInputRequest({
      sessionId: conversation.sessionId,
      userId: conversation.userId,
      requestId,
      answer: said(answer),
      strict: true,
      actorUserId: actor.id,
      teamId,
    })

    return
  }
  const briefingAnswer =
    request.channelId &&
    request.category === 'preference' &&
    !request.questions?.length &&
    request.options?.length &&
    !request.multiSelect &&
    actor.id === conversation.userId
      ? await (
          await import('./proactive-replies')
        ).clarifiedBriefing(
          { teamId, ownerId: actor.id },
          conversation.sessionId,
          request.channelId,
          requestId,
          said(answer),
        )
      : undefined

  if (!(await resolveInputRequest(conversation.sessionId, conversation.userId, requestId, request)))
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  const who = { displayName: actor.displayName, owner: actor.id === conversation.userId }

  await wakeAsker(
    conversation,
    request,
    teamId,
    answerNotice(request, answer, who),
    briefingAnswer,
    publicAnswer(request, answer, who),
  )
  if (request.channelId) await recordInChannel(conversation, request, answer, actor)
  await tellAbout(conversation, request, answer, who, teamId)
}

async function decideInstallation(
  { conversation, requestId, actor, teamId, answer }: Parameters<typeof answerDecision>[0],
  request: InputRequest,
) {
  const { skillImport, skillSource } = request
  const scope = answer.skillInstall

  if (!skillImport || !skillSource || !scope)
    throw new AppError(400, 'invalid_skill_decision', 'Use the skill installation card.')
  if (actor.id !== conversation.userId || teamId !== conversation.teamId)
    throw new AppError(403, 'forbidden', 'Only the task owner can approve an installation.')
  const { sessionId, userId } = conversation

  if (!(await resolveInputRequest(sessionId, userId, requestId, request)))
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  if (scope !== 'cancel') {
    try {
      const { installReviewedSkill } = await import('./skill-store/task-import')

      await installReviewedSkill(
        { teamId, sessionId, userId },
        requestId,
        { skillImport, skillSource },
        scope,
      )
    } catch (error) {
      await reopenInputRequest(sessionId, userId, request)
      throw error
    }
  }
  const destination = scope === 'team' ? 'Workspace' : 'Personal'
  const text =
    scope === 'cancel'
      ? 'Installation cancelled. Do not install this skill.'
      : `Installed ${skillImport.name} in ${destination}.`
  const who = { displayName: actor.displayName, owner: true }

  // A failed notification must never reopen a completed installation.
  await wakeAsker(
    conversation,
    request,
    teamId,
    text,
    undefined,
    publicAnswer(request, { text }, who),
  ).catch((error: unknown) => {
    logError('agent.skill_import.notification_failed', error, { session_id: sessionId })
  })
}

/**
 * A person dismisses an open question: it is closed and the agent that asked is woken to
 * carry on without it, with the reason when one was given. Refused once it is no longer open.
 */
export async function dismissDecision(args: {
  conversation: AgentConversation
  requestId: string
  actor: { id: string; displayName: string }
  teamId: string
  reason?: string
}): Promise<void> {
  const { conversation, requestId, actor, teamId, reason } = args
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (
    !request ||
    !(await resolveInputRequest(conversation.sessionId, conversation.userId, requestId, request))
  )
    throw new AppError(409, 'decision_already_answered', 'This question is no longer open')
  const by = `${JSON.stringify(actor.displayName)}, ${actor.id === conversation.userId ? "this conversation's owner" : 'a teammate'}`

  await wakeAsker(
    conversation,
    request,
    teamId,
    [
      `Your question (requestId ${request.id}) was dismissed by ${by}: no answer is coming.`,
      ...(reason ? [`Reason: ${JSON.stringify(reason)}`] : []),
      `Question: ${request.question}`,
      'Carry on without it as far as you can and say what you assumed. Do not ask it again unless something has changed.',
    ].join('\n'),
  )
}

/**
 * Wakes the agent that asked with what became of its question, which is
 * already taken: if the agent cannot be told, now or once its turn comes, the
 * question is open again so it can be retried.
 */
async function wakeAsker(
  conversation: AgentConversation,
  request: InputRequest,
  teamId: string,
  notice: string,
  briefingAnswer?: import('./proactive-replies').BriefingRequest,
  decision?: ReturnType<typeof publicAnswer>,
) {
  const { startConversationTurn } = await import('./conversation-turn')
  const { run } = await startConversationTurn(
    {
      userId: conversation.userId,
      teamId,
      targetSessionId: conversation.sessionId,
      messageId: answerTurnId(conversation.sessionId, request.id),
      locale: conversation.metadata?.locale ?? 'en-US',
      queueOnly: Boolean(conversation.workspace?.projectId),
      ...(!request.skillImport ? { answers: request } : {}),
      ...(briefingAnswer ? { briefingAnswer } : {}),
    },
    conversation,
    notice,
    'agent.resource',
    { ...systemSender(request.channelId ? CHANNEL_DECISION_SENDER : SENDER, 'Ngertiin'), decision },
  ).catch(async (error: unknown) => {
    if (!request.skillImport)
      await reopenInputRequest(conversation.sessionId, conversation.userId, request)
    throw error
  })

  run.catch((error: unknown) => {
    logError('agent.decision.answer_turn_failed', error, { session_id: conversation.sessionId })
  })
}

/**
 * Tells each conversation the question was `about` the answer, as Ngertiin, so
 * it need not ask again: only those the asker may message, as when it was
 * asked. The asker already has the answer, so a failure here is only logged.
 */
async function tellAbout(
  conversation: AgentConversation,
  request: InputRequest,
  answer: DecisionAnswer,
  who: Answerer,
  teamId: string,
) {
  const linked = new Set(conversation.linkedResources?.map((resource) => resource.id))
  const refs = (request.about ?? []).filter((ref) => !linked.has(ref))

  if (!refs.length) return
  const { authorizeThreadDelivery } = await import('./thread-bridge')
  const { startConversationTurn } = await import('./conversation-turn')
  const locale = conversation.metadata?.locale ?? 'en-US'
  const asker = { sessionId: conversation.sessionId, title: conversation.title }

  for (const ref of refs) {
    try {
      const { target } = await authorizeThreadDelivery({
        userId: conversation.userId,
        teamId,
        sessionId: conversation.sessionId,
        locale,
        targetSessionId: ref,
      })
      const { run } = await startConversationTurn(
        { userId: target.userId, teamId, targetSessionId: ref, messageId: randomUUID(), locale },
        target,
        answerNotice(request, answer, who, asker),
        'agent.resource',
        { ...systemSender(SENDER, 'Ngertiin'), decision: publicAnswer(request, answer, who) },
      )

      run.catch((error: unknown) => {
        logError('agent.decision.about_turn_failed', error, { session_id: ref })
      })
    } catch (error) {
      logError('agent.decision.about_notice_failed', error, {
        session_id: ref,
        source_session_id: conversation.sessionId,
      })
    }
  }
}

/** A login-status button is ordinary text; secret values never enter this endpoint. */
function credentialStatusChoice(request: InputRequest, answer: DecisionAnswer): boolean {
  return (
    !request.secretName &&
    !request.questions?.length &&
    answer.text === undefined &&
    answer.questions === undefined &&
    (answer.choices?.length ?? 0) > 0 &&
    (answer.choices?.every((choice) => request.options?.includes(choice)) ?? false)
  )
}
