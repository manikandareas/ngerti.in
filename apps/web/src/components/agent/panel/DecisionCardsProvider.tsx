import { useMemo } from 'react'

import {
  AskedCardsContext,
  DecisionAnswersContext,
  WaitingAnswersContext,
  askedCards,
  decisionAnswers,
} from './decisionAnswers'
import { DECISION_NOTICE } from './decisionNotice'

import type { Message, Tab } from './model'
import type { ReactNode } from 'react'

/** Fingerprint only the parts that affect decision cards so text streaming never invalidates context. */
function decisionFingerprint(messages: readonly Message[]): string {
  const chunks: string[] = []

  for (const message of messages) {
    if (message.role === 'assistant') {
      for (const part of message.parts) {
        if (part.type === 'tool' && part.toolName === 'request_user_decision') {
          chunks.push(
            `ask:${part.toolCallId}:${part.state}:${String(message.createdAt ?? '')}:${JSON.stringify(part.output ?? null)}`,
          )
        }
      }
      continue
    }
    const isDecisionNotice = message.metadata?.sender.id === DECISION_NOTICE
    const text = message.parts
      .map((part) => (part.type === 'text' ? part.text : ''))
      .join('')
      .trim()

    if (isDecisionNotice || text.startsWith('Saved ')) chunks.push(`ans:${message.id}:${text}`)
  }

  return chunks.join('|')
}

/** A transcript's question cards and their answers, for the cards and notices drawn in it. */
export function DecisionCardsProvider({
  messages,
  waiting,
  children,
}: {
  messages: readonly Message[]
  waiting?: Tab['waitingAnswers']
  children: ReactNode
}) {
  const fingerprint = decisionFingerprint(messages)
  const waitingKey = (waiting ?? []).map((entry) => `${entry.requestId}:${entry.note}`).join('|')

  // eslint-disable-next-line react-hooks/exhaustive-deps -- fingerprint captures all decision-relevant parts
  const answers = useMemo(() => decisionAnswers(messages), [fingerprint])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fingerprint captures all decision-relevant parts
  const asked = useMemo(() => askedCards(messages), [fingerprint])
  const notes = useMemo(
    () => new Map((waiting ?? []).map((entry) => [entry.requestId, entry.note])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- waitingKey captures all entries
    [waitingKey],
  )

  return (
    <DecisionAnswersContext.Provider value={answers}>
      <AskedCardsContext.Provider value={asked}>
        <WaitingAnswersContext.Provider value={notes}>{children}</WaitingAnswersContext.Provider>
      </AskedCardsContext.Provider>
    </DecisionAnswersContext.Provider>
  )
}
