import { useProactiveSettings } from '../../api/proactive'
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { DecisionTitle } from '../../components/agent/panel/DecisionTitle'
import { botChatQuestion } from '../../components/channels/botChatQuestion'
import { ChiefIntroduction } from '../../components/channels/ChiefIntroduction'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { toast } from '../../components/ui/toast'
import { useWorkspaceTab } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'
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

import { BoardSection } from './HomeBoard'
import { EmptyHeader, Header } from './HomeHeader'
import { GoalsPanel, RoutinePanel } from './HomePanels'
import { Ghost, Loading, Pill, SectionHead } from './parts'
import { PIXEL_ART } from './pixelArt'

import type { HomeProps, OpenPage } from './parts'
import type { InboxQuestion } from '../inbox/inboxItems'
import type { InboxReply } from '../inbox/useInbox'

/**
 * The landing page: the Inbox's next question, the Board's tickets that run or
 * wait on the viewer, and their Goals and Routines, each opening its own page.
 */
export function HomeView({ teamId, onOpenConversation, onOpenLink }: HomeProps) {
  const sessions = useAgentSessions(teamId)
  const chief = useProactiveSettings(teamId)
  const picks = useAgentAvatarPicks()
  const bots = (sessions.data ?? []).filter((row) => isBotRow(row, picks.get(row.sessionId)))
  const settings = chief.data
  const dm = settings?.dmChannelId
  const bot = bots.find((row) => row.sessionId === settings?.chiefBotId)

  if (sessions.isLoading || chief.isLoading) return <Loading />
  if (
    settings?.status === 'setup' &&
    dm &&
    settings.chiefBotId &&
    sessions.data?.every(({ sessionId }) => sessionId === settings.chiefBotId || sessionId === dm)
  ) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <section className="m-auto flex w-full max-w-[480px] flex-col items-center gap-4 px-5 py-8 text-center">
          <AgentAvatar
            agentId={settings.chiefBotId}
            avatar={bot?.avatar}
            avatarBackground={bot?.avatarBackground}
            size={84}
            animated
            showBadge={false}
          />
          <h1 className="text-[26px] font-semibold tracking-tight text-primary">
            {settings.chiefName
              ? t('Meet {name}', { name: settings.chiefName })
              : t('Welcome to Ngertiin')}
          </h1>
          <ChiefIntroduction
            key={teamId}
            teamId={teamId}
            settings={settings}
            onStarted={() => onOpenConversation(dm)}
          />
        </section>
      </div>
    )
  }

  const page = (path: string) => onOpenLink(`/teams/${encodeURIComponent(teamId)}/${path}`)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-[720px] space-y-12 px-6 py-14">
        {sessions.data && bots.length === 0 ? (
          <EmptyHeader teamId={teamId} page={page} />
        ) : (
          <Header bots={bots} teamId={teamId} />
        )}
        <InboxSection
          teamId={teamId}
          onOpenConversation={onOpenConversation}
          onOpenLink={onOpenLink}
          page={page}
        />
        <BoardSection teamId={teamId} page={page} />
        <div className="grid grid-cols-2 gap-3">
          <GoalsPanel teamId={teamId} onOpenConversation={onOpenConversation} />
          <RoutinePanel teamId={teamId} onOpenConversation={onOpenConversation} />
        </div>
      </div>
    </div>
  )
}

// ─── Inbox ─────────────────────────────────────────────────────────────────

function InboxSection({
  teamId,
  onOpenConversation,
  onOpenLink,
  page,
}: HomeProps & { page: OpenPage }) {
  const { isActive } = useWorkspaceTab()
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

  return (
    <section>
      <SectionHead
        title={t('Inbox · only you can decide')}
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
      {!rows ? (
        <Loading />
      ) : open?.website ? (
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
      ) : open ? (
        <div className="relative">
          <DecisionCard
            home
            key={open.request.id}
            teamId={teamId}
            conversation={open.conversation}
            bot={open.bot}
            request={open.request}
            keys={isActive}
            onAnswer={(reply) => answer(open, reply)}
            onSnooze={(until) => {
              next()
              void snoozeQuestion(teamId, open.conversation.sessionId, open.request.id, until)
            }}
            onDismiss={(reason) => answer(open, { dismissed: true, reason: reason || undefined })}
            onOpenSource={(source) => openListed(teamId, source, onOpenConversation)}
            onOpenLink={onOpenLink}
          />
        </div>
      ) : (
        <Ghost art={PIXEL_ART.inbox} note={t('Nothing needs you yet')}>
          <SampleDecision />
        </Ghost>
      )}
    </section>
  )
}

/** How many of its options 1–9 choose: none for words, a form or a connection. */
function digitsOf(request: InboxQuestion['request']) {
  const { part, typed } = botChatQuestion(request)

  return Math.min(pageChoice(part.input, typed)?.keyOptions?.length ?? 0, 9)
}

/** What a question looks like, behind an empty Inbox. */
function SampleDecision() {
  return (
    <div className="chat-ask decision-folder decision-home">
      <DecisionTitle>{t('Allow this Bot to push its branch?')}</DecisionTitle>
      <div className="mt-2">
        <p className="text-[13.5px] text-secondary">
          {t(
            'Tests pass in the worktree. Pushing writes to GitHub with your credentials, so it waits for you.',
          )}
        </p>
        <div className="mt-3 rounded-xl bg-surface-sunken px-4 py-3 font-mono text-[13px] text-primary">
          git push -u origin feature
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Pill onClick={() => {}}>{t('Deny')}</Pill>
          <Pill primary onClick={() => {}}>
            {t('Allow once')}
          </Pill>
        </div>
      </div>
    </div>
  )
}
