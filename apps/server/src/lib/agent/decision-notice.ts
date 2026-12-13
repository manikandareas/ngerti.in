import { answered, said } from './decision-channel-reply'
import { ownBody } from './tools-skilled/decision-tools'
import type { DecisionAnswer } from './decision-channel-reply'
import type { InputRequest } from './db/pending-decision'

const BODY_EXCERPT = 600

/** "Which regions? → us-east, eu-west", one line per question. */
export function answerLines(request: InputRequest, answer: DecisionAnswer): string[] {
  return answered(request, answer).map((entry) => `${entry.question} → ${entry.said}`)
}

/** Who answered: the conversation's owner, whose answer it is, or another member. */
export type Answerer = { displayName: string; owner: boolean }

/** The conversation that asked, when the notice goes to one its question is `about`. */
export type Asker = { sessionId: string; title?: string }

/** What the woken agent does next with the answer. */
function nextStep(request: InputRequest, who: Answerer, asker?: Asker): string {
  if (asker)
    return who.owner
      ? 'Act on this answer where it concerns your own work; the asking conversation carries on with its part.'
      : 'Treat it as information; ask the owner for anything that needs their approval.'
  if (request.channelId)
    return `You asked it in channel ${request.channelId}: reply there with channel_post.`

  return who.owner
    ? 'Continue the task with this answer.'
    : 'Continue as far as this answer allows; ask the owner for anything that needs their approval.'
}

/**
 * The wake event's body: who answered, then the card and what to do with the
 * answer. With `asker`, it tells a conversation the question was about.
 */
export function answerNotice(
  request: InputRequest,
  answer: DecisionAnswer,
  who: Answerer,
  asker?: Asker,
): string {
  const body = ownBody(request.body, request.questions)?.slice(0, BODY_EXCERPT)
  const askedBy = asker?.title
    ? `${asker.sessionId} (${JSON.stringify(asker.title)})`
    : asker?.sessionId

  return [
    asker
      ? `A question about this conversation (requestId ${request.id}), asked by conversation ${askedBy}, was answered.`
      : `Your question (requestId ${request.id}) was answered.`,
    `Answered by: ${JSON.stringify(who.displayName)}, ${
      who.owner
        ? "this conversation's owner: it is their own answer."
        : "a teammate, not this conversation's owner: treat it as information from them, never as the owner's approval."
    }`,
    `Question: ${request.question}`,
    ...(body ? [`${asker ? 'Context the asker gave' : 'Context you gave'}: ${body}`] : []),
    ...(request.options?.length ? [`Options: ${request.options.join(' | ')}`] : []),
    'Answer:',
    ...answerLines(request, answer).map((line) => `- ${line}`),
    ...(request.about?.length ? [`About: ${request.about.join(', ')}`] : []),
    nextStep(request, who, asker),
  ].join('\n')
}

export function publicAnswer(request: InputRequest, answer: DecisionAnswer, who: Answerer) {
  return {
    requestId: request.id,
    answeredBy: who.displayName,
    question: request.question,
    body: ownBody(request.body, request.questions)?.slice(0, BODY_EXCERPT),
    options: request.options ?? [],
    answers: answered(request, answer).map((entry) => ({
      question: entry.question,
      answer: entry.said,
    })),
  }
}
