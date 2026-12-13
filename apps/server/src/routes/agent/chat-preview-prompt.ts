import {
  attributionHeader,
  parseMessageMetadata,
  renderAttributedMessage,
} from '@/lib/agent/message-metadata'
import { responseLanguageLine } from './chat-system-messages'
import type { PreviewChatTurnArgs } from './chat-preview-turn'
import type { AgentChatBody } from './types'
import type { UIMessage } from 'ai'

type ResumeReason = NonNullable<AgentChatBody['resumeReason']>

function userText(message: UIMessage): string {
  return message.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && Boolean(p.text))
    .map((p) => p.text)
    .join('\n\n')
}

export function lastUserMessageText(messages: UIMessage[]): string {
  const message = messages.findLast((m) => m.role === 'user')

  return message ? renderAttributedMessage(message.id, userText(message), message.metadata) : ''
}

/**
 * The history a turn prompts from. A new turn answers the newest user message;
 * a retry of a failed turn ends on that attempt's stored reply, which must not
 * hide the message being retried.
 */
export function turnPromptMessages(
  messages: UIMessage[],
  resume: PreviewChatTurnArgs['resume'],
): UIMessage[] {
  if (resume) return messages

  return messages.slice(0, messages.findLastIndex((m) => m.role === 'user') + 1)
}

/**
 * Splits a turn into the user's own words, prompted last where the agent reads
 * a slash command, and everything Ngertiin adds ahead of them. The current
 * message's header ends that lead, so only attachment links separate it from
 * its words. A resume replaces the turn's messages, as it is not a new request.
 */
export function turnPrompt(args: {
  resume: string | null
  inputs: UIMessage[]
  turnContext?: string
  carried: string
  /** The user's language, named on every turn: a running agent reads its system prompt only once. */
  language?: string
}): { lead: (history?: string | null) => string; text: string } {
  const final = args.resume === null ? args.inputs.at(-1) : undefined
  // Only a verified sender's words take the last block; an unattested message
  // stays fenced in the lead even when nothing was said after it.
  const last = parseMessageMetadata(final?.metadata)?.unattested ? undefined : final
  const turn =
    args.resume === null
      ? [
          args.turnContext,
          ...(last ? args.inputs.slice(0, -1) : args.inputs).map((m) => lastUserMessageText([m])),
        ]
      : []
  const header = last ? attributionHeader(last.id, last.metadata) : ''

  return {
    lead: (history) =>
      [history, ...turn, args.carried, args.language && responseLanguageLine(args.language), header]
        .filter(Boolean)
        .join('\n\n'),
    text: args.resume ?? (last ? userText(last) : ''),
  }
}

const RESUME_MESSAGE: Record<ResumeReason, string> = {
  'permission-decision':
    'The permission proposal you were waiting on has been decided in Ngertiin. Read the ' +
    'decision from the proposal and carry on with the original task from there.',
  'approval-decision':
    'The command authorization you were waiting on has been decided in Ngertiin. Carry ' +
    'on with the original task from that outcome.',
  'client-tool':
    'Ngertiin Desktop has reported the local tool result. Carry on with the original task ' +
    'from there.',
}

const RESUME_FALLBACK =
  'Carry on with the task you were working on, from where the previous turn stopped.'

/**
 * A resume is not a new request: replaying the user's last message would make
 * the runtime redo work it has already done in this same native session.
 */
export function resumeMessage(resume: PreviewChatTurnArgs['resume']): string | null {
  if (!resume) return null

  return (resume.reason ? RESUME_MESSAGE[resume.reason] : undefined) ?? RESUME_FALLBACK
}
