import { answerDecision } from '../../views/inbox/useInbox'
import { inputRequestKey } from '../agent/summary/sessionInputRequests'
import type { LinkedQuestion } from '../agent/summary/useSessionInputRequests'
import { useSessionInputRequests } from '../agent/summary/useSessionInputRequests'

import { BotChatQuestion } from './BotChatQuestions'
import { ChooseAccessBanner } from './channelParts'
import { useBotCredentials } from './useBotCredentials'

import type { TimelineRow } from './ChannelMessages'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { CredentialSelectorControl } from '../agent/panel/credentialSections'
import type { ReactNode } from 'react'

const noQuestions: TimelineRow[] = []
const chooseAccess: TimelineRow = {
  at: Number.MAX_SAFE_INTEGER,
  key: 'choose-access',
  node: (
    <div className="px-[2.375rem]">
      <ChooseAccessBanner />
    </div>
  ),
}
const accessOnly = [chooseAccess]

/**
 * The open questions of a Bot and of every agent under it, as lines in the Bot's
 * chat at the time each was asked, drawn from the same records the Inbox reads,
 * so answering here answers there. An answer wakes the agent that asked, which
 * replies where it asked; no message is sent. The card leaves at once, and comes
 * back with the error if the answer was refused. Dismissing withdraws it
 * unanswered, and the agent that asked is told.
 * The Bot's own Connect cards select through the Bot's credential picker, which
 * its owner also gets in Bot details. Anyone else reads the Bot's selection there.
 */
export function useBotChatQuestions(
  teamId: string,
  botId: string | undefined,
  botOwned: boolean,
  onOpenSession: (sessionId: string) => void,
  /** The chat has no posts yet: the choose-access banner goes under its intro, not in the timeline. */
  empty: boolean,
  groupChannelId?: string,
  choosingRuntime = false,
  linked: readonly LinkedQuestion[] = [],
  originId?: string,
): {
  rows: TimelineRow[]
  credentials?: CredentialSelectorControl & { unset: boolean }
  banner?: ReactNode
} {
  const botCredentials = useBotCredentials(teamId, botId)
  const ownCredentials = botOwned ? botCredentials : undefined
  // A chat opening draws what the Inbox lists now, never a cached row's old
  // questions, and never another Bot's.
  const { requests } = useSessionInputRequests(botId ?? null, teamId, groupChannelId, linked)

  const rows = requests.map((request) => {
    const answer = (decision: DecisionAnswer, requestId: string) =>
      void answerDecision(teamId, request.sessionId, requestId, {
        ...decision,
        expected: {
          category: request.inputRequest.category,
          version: request.inputRequest.updatedAt ?? request.inputRequest.askedAt,
          ...(linked.some((row) => row.sessionId === request.sessionId && row.id === requestId)
            ? { originId }
            : {}),
        },
      })

    return {
      at: Date.parse(request.inputRequest.askedAt) || 0,
      key: `question-${inputRequestKey(request)}`,
      node: (
        <div data-open-question={request.inputRequest.id}>
          <BotChatQuestion
            request={request}
            teamId={teamId}
            credentials={request.sessionId === botId ? ownCredentials : undefined}
            // Only questions from another conversation link back to their source.
            onOpenSession={request.sessionId === botId ? undefined : onOpenSession}
            dismissible
            onAnswer={answer}
          />
        </div>
      ),
    }
  })

  // A Bot never given computers or credentials is asked to choose, below everything said so far.
  const banner = !choosingRuntime && ownCredentials?.unset ? <ChooseAccessBanner /> : undefined

  let timeline: TimelineRow[] = rows.length ? rows : noQuestions

  if (banner && !empty) timeline = rows.length ? [...rows, chooseAccess] : accessOnly

  return {
    rows: timeline,
    credentials: botCredentials,
    banner: empty ? banner : undefined,
  }
}
