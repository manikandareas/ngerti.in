import { MessageCircleQuestion } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { answerDecision } from '../../../views/inbox/useInbox'
import { BotChatQuestion } from '../../channels/BotChatQuestions'
import { Chevron, Row, chip } from '../../secondary-sidebar/rows'
import { fromNow } from '../../secondary-sidebar/rowLabels'

import { SummarySection } from './ChatSummaryRows'
import { inputRequestKey } from './sessionInputRequests'

import type { SessionInputRequest } from './sessionInputRequests'

export function SessionInputQueue({
  teamId,
  requests,
  failed,
  loaded,
  onSelect,
}: {
  teamId: string
  requests: SessionInputRequest[]
  failed: boolean
  loaded: boolean
  onSelect: (request: SessionInputRequest) => void
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const title = requests.length
    ? t('Needs your input · {count}', { count: requests.length })
    : t('Needs your input')

  if (loaded && !failed && requests.length === 0) return null

  return (
    <SummarySection title={title}>
      {!loaded && !failed && requests.length === 0 && (
        <p className="px-2.5 py-2 text-[12px] text-tertiary">{t('Checking for questions...')}</p>
      )}
      {failed && (
        <p role="status" className="px-2.5 py-2 text-[12px] text-warning">
          {t('Could not refresh questions. Retrying automatically.')}
        </p>
      )}
      <ul>
        {requests.map((request) => {
          const id = inputRequestKey(request)
          const open = expanded === id

          return (
            <Row
              key={id}
              wrap
              icon={<MessageCircleQuestion className="text-warning" />}
              title={request.inputRequest.question}
              note={`${request.title || t('Untitled task')} · ${fromNow(request.inputRequest.askedAt)}`}
              expanded={open}
              onClick={() => setExpanded(open ? null : id)}
              end={<Chevron open={open} />}
            >
              {open && (
                <div className="px-3 pb-3">
                  {!request.readOnly &&
                    !request.inputRequest.secretName &&
                    !request.inputRequest.credentials?.length &&
                    !request.inputRequest.providers?.length && (
                      <BotChatQuestion
                        request={request}
                        teamId={teamId}
                        fullBody
                        dismissible
                        onAnswer={(answer, requestId) =>
                          void answerDecision(teamId, request.sessionId, requestId, {
                            ...answer,
                            expected: {
                              category: request.inputRequest.category,
                              version:
                                request.inputRequest.updatedAt ?? request.inputRequest.askedAt,
                            },
                          })
                        }
                      />
                    )}
                  <button
                    type="button"
                    className={`${chip} mt-2`}
                    onClick={() => onSelect(request)}
                  >
                    {t('Reply in chat')}
                  </button>
                </div>
              )}
            </Row>
          )
        })}
      </ul>
    </SummarySection>
  )
}
