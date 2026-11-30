import { MessageCircleQuestion } from 'lucide-react'

import { t } from '../../../i18n'

import { SummarySection } from './ChatSummaryRows'
import { inputRequestKey } from './sessionInputRequests'

import type { SessionInputRequest } from './sessionInputRequests'

export function SessionInputQueue({
  requests,
  failed,
  loaded,
  onSelect,
}: {
  requests: SessionInputRequest[]
  failed: boolean
  loaded: boolean
  onSelect: (request: SessionInputRequest) => void
}) {
  const title = requests.length
    ? t('Needs your input · {count}', { count: requests.length })
    : t('Needs your input')

  return (
    <SummarySection title={title}>
      {!loaded && !failed && requests.length === 0 && (
        <p className="py-1 text-[12px] text-tertiary">{t('Checking for questions...')}</p>
      )}
      {loaded && requests.length === 0 && (
        <p className="py-1 text-[12px] text-tertiary">{t('No questions waiting for you.')}</p>
      )}
      {failed && (
        <p role="status" className="py-1 text-[12px] text-warning">
          {t('Could not refresh questions. Retrying automatically.')}
        </p>
      )}
      {requests.map((request) => (
        <button
          key={inputRequestKey(request)}
          type="button"
          onClick={() => onSelect(request)}
          className="-mx-1.5 flex items-start gap-2.5 rounded-md px-1.5 py-2 text-left outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <MessageCircleQuestion aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[12px] font-medium text-main">
              {request.title || t('Untitled task')}
            </span>
            <span className="mt-0.5 block truncate text-[12px] leading-5 text-secondary">
              {request.inputRequest.question}
            </span>
          </span>
        </button>
      ))}
    </SummarySection>
  )
}
