// The Inbox's open question drawn with the redesign's AskLine, for the chat gallery: the same
// line a Bot's chat and a Task's reply draw, at the page's headline size. Prototype only.
import { QuestionSource } from '../../views/inbox/QuestionRail'

import { AskLine } from './AskLine'

import type { AskContext } from './AskLine'
import type { InboxQuestion } from '../../views/inbox/inboxItems'

const HOUR = 3_600_000
const noop = () => {}

export function RedesignInboxPage({
  row,
  context,
  onAnswer,
  onSnooze,
  onDismiss,
}: {
  row: InboxQuestion
  context?: AskContext
  onAnswer: (answer: string) => void
  onSnooze: (until: Date) => void
  onDismiss: () => void
}) {
  const source = row.bot ?? row.conversation
  const { request } = row

  return (
    <article className="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-6 pb-10 pt-12">
      <QuestionSource
        conversation={source}
        askedAt={request.askedAt}
        updatedAt={request.updatedAt}
        onOpen={noop}
      />
      <AskLine
        request={request}
        agent={source.title}
        context={context}
        size="page"
        keys
        onAnswer={onAnswer}
        onSnooze={() => onSnooze(new Date(Date.now() + HOUR))}
        onDismiss={onDismiss}
      />
    </article>
  )
}
