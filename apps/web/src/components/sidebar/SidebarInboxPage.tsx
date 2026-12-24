import { useCloudInbox } from '../../api/cloud'
import { t } from '../../i18n'
import { snoozeQuestion } from '../../views/inbox/dismissQuestion'
import { openQuestion } from '../../views/inbox/inboxItems'
import { selectInboxQuestion, useInboxSelection } from '../../views/inbox/inboxSelection'
import { QuestionRail, SnoozedRail } from '../../views/inbox/QuestionRail'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'
import { SIDEBAR_GROUP_TITLE_CLASS } from '../SidebarNavItem'
import { SkeletonReveal } from '../SkeletonReveal'

import { SidebarSectionSkeleton } from './parts'

import type { UIEventHandler } from 'react'

/** The sidebar's Inbox page: the open questions, one opening in the Inbox beside it, and those snoozed below. */
export function SidebarInboxPage({
  teamId,
  onOpenInbox,
  onScroll,
}: {
  teamId: string
  onOpenInbox: () => void
  onScroll: UIEventHandler<HTMLElement>
}) {
  const paused = useCloudInbox(teamId)
  const rows = useInboxQuestions(teamId)
  const snoozed = useInboxQuestions(teamId, undefined, true)
  const selected = useInboxSelection(teamId)
  const open = rows ? openQuestion(rows, selected) : undefined

  return (
    <div className="sidebar-page-layout flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center px-2.5 pb-1">
        <h3 className={SIDEBAR_GROUP_TITLE_CLASS}>{t('Inbox')}</h3>
      </div>
      <nav
        onScroll={onScroll}
        className="sidebar-page-list min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2 scrollbar-thin scrollbar-overlay"
      >
        <SkeletonReveal
          className="t-sidebar-section-reveal"
          ready={rows !== null}
          skeleton={<SidebarSectionSkeleton />}
        >
          {paused.map((item) => (
            <button
              type="button"
              key={item.ref}
              onClick={onOpenInbox}
              className="w-full truncate rounded-lg p-2 text-left text-[13px] hover:bg-state-hover"
            >
              {t('Routine paused')} · {item.name}
            </button>
          ))}
          {rows?.length === 0 && !paused.length ? (
            <p className="px-3 py-6 text-center text-[12px] text-tertiary">
              {t("You're all caught up")}
            </p>
          ) : (
            <QuestionRail
              rows={rows ?? []}
              openId={open?.request.id}
              onSelect={(row) => {
                selectInboxQuestion(teamId, row.request.id)
                onOpenInbox()
              }}
            />
          )}
          <SnoozedRail
            rows={snoozed ?? []}
            onUnsnooze={(row) =>
              void snoozeQuestion(teamId, row.conversation.sessionId, row.request.id, null)
            }
          />
        </SkeletonReveal>
      </nav>
    </div>
  )
}
