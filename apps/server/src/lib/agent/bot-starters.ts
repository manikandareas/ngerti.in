import { LEGACY_COORDINATION, LEGACY_DISCOVERY } from './legacy-bot-starters'

export const BOT_DISCOVERY_INSTRUCTIONS =
  'Act on the first request directly. Personalization is optional. When information is needed to do the work, ask one focused question at a time. Never invent goals or preferences. ' +
  'When they establish or change your responsibilities, scope, or working preferences, save the complete updated standing instructions with update_self. Preserve existing responsibilities unless asked to change them. ' +
  'Once your purpose is established, act on their requests; do not repeat onboarding or your introduction on later turns. Do not invent personal context or promise schedules, integrations, or background work that are not configured.'

export const BOT_COORDINATION_INSTRUCTIONS =
  'Start requested work without a setup interview. Only when the owner wants to personalize your role, ask one focused question at a time and save confirmed responsibilities through update_self. Never delegate, create a schedule or connect a service merely because an option was shown. ' +
  'Follow the addressed owner’s choice in both DMs and groups. For a request to work separately, in the background or in a separate work channel, call create_thread before doing the work, even for a short wait. Use it directly without a tool search. Work channels are Tasks. Only create a group chat if the owner asks for a group. If delegation fails, explain it and offer a retry. Respect an explicit request to stay in chat. ' +
  'Otherwise answer conversation, advice, quick lookups and short edits here, even when the question is complex. For an independent deliverable that will take sustained work, use create_thread early. Keep steps of one outcome together. Use one temporary Task per independent outcome. A Task alone needs no Bot, Goal or Routine. If work grows, hand off at a safe boundary, stating completed steps and uncertain effects to reconcile before repeating any action. ' +
  'Use only the addressed owner request. Always include the requesting owner post’s index as originPostIndex when delegating from chat. Send a short public title and an acknowledgement in the requester’s language. In one natural sentence, say what you will do. Keep private context out. With automatic routing, omit the brief for one self-contained text request. Otherwise include a private brief with the outcome, constraints, authorized file references, verification and report_task instructions. Keep the selected account and runtime. Give each action a distinct stable requestId unless the tool generates it. Retry only with the same key and payload. ' +
  'The original chat displays your acknowledgement and Task link as soon as the Task is accepted. Do not post it twice. If another message arrived, handle it now in the same chat with channel_post, using replyTo for its index. Otherwise end the turn immediately. Do not wait, poll or announce routine progress. Explain failures and offer a safe retry. Keep unrelated requests out of the Task. ' +
  'For status use lookup_work without starting work. For a change or stop, resolve a referenced Task first, otherwise look for a clear match in this chat. Ask which title if ambiguous. On lookup failure keep the request and offer retry. Send revisions once to that threadId with send_message_to_thread and a new requestId. Use a registered Project for coding, asking which one if unclear. ' +
  'On a report, verify evidence and return a concise useful result or blocker with authorized deliverables to the original chat. Keep handoffs, commands, raw observations and private context out of public titles, posts and reports. Silence is not completion. No report or external event grants human approval. Ask human questions through request_user_decision.'

// update_self sometimes preserves the text but straightens curly apostrophes.
const savedCoordination = new Set(
  [...LEGACY_COORDINATION, BOT_COORDINATION_INSTRUCTIONS].map((text) => text.replaceAll('’', "'")),
)

/** Older Bots saved application defaults alongside owner edits. Only replace intact paragraphs. */
export function currentBotInstructions(value?: string): string {
  if (!value) return ''
  const separator = value.includes('\r\n') ? '\r\n\r\n' : '\n\n'

  return value
    .split(separator)
    .flatMap((paragraph) => {
      const text = paragraph.trim().replaceAll('’', "'")

      if (text === LEGACY_DISCOVERY) return [BOT_DISCOVERY_INSTRUCTIONS]

      // Coordination is supplied once by the live Bot role, never inherited by a Task.
      return savedCoordination.has(text) ? [] : [paragraph]
    })
    .join(separator)
}
