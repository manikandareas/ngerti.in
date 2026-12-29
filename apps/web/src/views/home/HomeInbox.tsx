import { useCloudInbox } from '../../api/cloud'
import { botChatQuestion } from '../../components/channels/botChatQuestion'
import { CloudInboxItem } from '../../components/cloud/CloudRoutines'
import { toast } from '../../components/ui/toast'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { DecisionCard } from '../inbox/DecisionCard'
import { snoozeQuestion } from '../inbox/dismissQuestion'
import { openQuestion } from '../inbox/inboxItems'
import { selectInboxQuestion, useInboxSelection } from '../inbox/inboxSelection'
import { KeyHint } from '../inbox/KeyHint'
import { openListed } from '../inbox/openListed'
import { pageChoice } from '../inbox/pageChoice'
import { QuestionSource } from '../inbox/QuestionRail'
import { replyInInbox } from '../inbox/useInbox'
import { useInboxQuestions } from '../inbox/useInboxQuestions'
import { WebsiteCard } from '../website/WebsiteCard'

import { Loading, SectionHead } from './parts'

import type { HomeProps, OpenPage } from './parts'
import type { InboxQuestion } from '../inbox/inboxItems'
import type { InboxReply } from '../inbox/useInbox'

export function InboxSection({
  teamId,
  onOpenConversation,
  onOpenLink,
  page,
}: HomeProps & { page: OpenPage }) {
  const { isActive } = useWorkspaceTab()
  const paused = useCloudInbox(teamId).at(0)
  const rows = useInboxQuestions(teamId)
  const selected = useInboxSelection(teamId)
  const open = rows ? openQuestion(rows, selected) : undefined
  const at = open && rows ? rows.indexOf(open) : -1
  const digits = open && !open.website && !open.request.skillImport ? digitsOf(open.request) : 0
  const next = () => {
    const row = rows?.at(at + 1) ?? rows?.at(at - 1)

    if (row) selectInboxQuestion(teamId, row.request.id)
  }
  const answer = (row: InboxQuestion, reply: InboxReply) => {
    const dismissed = 'dismissed' in reply

    next()
    replyInInbox(
      teamId,
      row.conversation.sessionId,
      row.request.id,
      'dismissed' in reply
        ? reply
        : {
            ...reply,
            expected: {
              category: row.request.category,
              version: row.request.updatedAt ?? row.request.askedAt,
            },
          },
      (reason) =>
        toast.error(
          dismissed ? t('Could not dismiss question') : t('Could not send your answer'),
          reason,
        ),
    )
  }

  if (!open && !paused) return null

  return (
    <section>
      <SectionHead
        title={t('Needs your input')}
        hint={
          <>
            {digits > 0 && (
              <KeyHint keys={[digits > 1 ? `1–${String(digits)}` : '1']} label={t('choose')} />
            )}
            <button type="button" className="hover:text-primary" onClick={() => page('inbox')}>
              {t('Open Inbox')}
            </button>
          </>
        }
      />
      <InboxContent
        teamId={teamId}
        rows={rows}
        open={open}
        paused={paused}
        isActive={isActive}
        onAnswer={answer}
        onSnooze={(row, until) => {
          next()
          void snoozeQuestion(teamId, row.conversation.sessionId, row.request.id, until)
        }}
        onOpenConversation={onOpenConversation}
        onOpenLink={onOpenLink}
      />
    </section>
  )
}

function InboxContent({
  teamId,
  rows,
  open,
  paused,
  isActive,
  onAnswer,
  onSnooze,
  onOpenConversation,
  onOpenLink,
}: HomeProps & {
  rows: ReturnType<typeof useInboxQuestions>
  open: InboxQuestion | undefined
  paused: ReturnType<typeof useCloudInbox>[number] | undefined
  isActive: boolean
  onAnswer: (row: InboxQuestion, reply: InboxReply) => void
  onSnooze: (row: InboxQuestion, until: Date | null) => void
}) {
  if (!rows) return <Loading />
  if (open?.website) {
    return (
      <WebsiteCard
        key={open.request.id}
        row={open.website}
        view="home"
        source={
          <QuestionSource
            conversation={open.bot ?? open.conversation}
            askedAt={open.request.askedAt}
            onOpen={() => onOpenConversation(open.conversation.sessionId)}
          />
        }
      />
    )
  }
  if (open) {
    return (
      <div className="relative">
        <DecisionCard
          home
          key={open.request.id}
          teamId={teamId}
          conversation={open.conversation}
          bot={open.bot}
          request={open.request}
          keys={isActive}
          onAnswer={(reply) => onAnswer(open, reply)}
          onSnooze={(until) => onSnooze(open, until)}
          onDismiss={(reason) => onAnswer(open, { dismissed: true, reason: reason || undefined })}
          onOpenSource={(source) => openListed(teamId, source, onOpenConversation)}
          onOpenLink={onOpenLink}
        />
      </div>
    )
  }
  if (paused) return <CloudInboxItem item={paused} onOpen={onOpenConversation} />

  return null
}

function digitsOf(request: InboxQuestion['request']) {
  const { part, typed } = botChatQuestion(request)

  return Math.min(pageChoice(part.input, typed)?.keyOptions?.length ?? 0, 9)
}
