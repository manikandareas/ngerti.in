import { Bot, File, Image as ImageIcon, ListTodo, Pencil, ScrollText, Users } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { useQueryClient } from '@tanstack/react-query'
import { request, withQuery } from '../../../workspace-request'
import { queryKeys } from '../../../lib/query/keys'
import { usesWorkspaceClient } from '../../../workspace-client'
import { Button } from '../../ui/button'
import { api } from '../../../api'
import { useConversationSidebar } from '../../../app/workspace/ConversationSidebarContext'
import { AgentAvatar } from '../AgentAvatar'
import { AgentProviderIcon } from '../panel/icons'
import { threadRuntimeName } from '../panel/threadBadges'
import { useAgentSessions } from '../../sidebar/agentSessions'
import { runtimeTurnActive } from '../../../lib/runtimeExecution'
import { Empty, Row, Section, LiveDot, presenceLabel, chip } from '../../secondary-sidebar/rows'
import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'
import { t } from '../../../i18n'
import { useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'
import { workspaceBindingKey } from '../../../lib/projectWorkspace'
import { setChatSummaryOpen, useChatSummaryDocked } from '../../../lib/chatSummaryPanel'
import { toast } from '../../ui/toast'
import { shellsFromRuntimeState } from '../panel/shells'

import { BackgroundTasksSection } from './ChatSummaryBackgroundTasks'
import { ChangesSection } from './ChatSummaryChanges'
import { ChatSummaryGoals } from './ChatSummaryGoals'
import { changesOf, splitFileName, subAgentsOf } from './chatSummaryModel'
import { SummaryRow, SummarySection } from './ChatSummaryRows'
import { SubAgentsSection } from './ChatSummarySubAgents'
import { ChatSummaryTaskActions } from './ChatSummaryTaskActions'
import { ProjectWorkspaceSection } from './ProjectWorkspaceSection'
import { summaryTriggerHome } from './chatSummaryTriggerHome'
import { ChatSummaryTriggers } from './ChatSummaryTriggers'
import { SessionInputQueue } from './SessionInputQueue'
import {
  PANE,
  TOGGLE,
  panelClass,
  slotClass,
  useDismissOutside,
  useSummaryPlacement,
} from './summaryPlacement'
import { useChatSummary } from './useChatSummary'

import type { OutputFile } from './chatSummaryModel'
import type { SessionInputRequest } from './sessionInputRequests'
import type { AgentConversation, ChannelAgent } from '../../../api/agent-types'
import type { JournalChatTarget } from '../../../lib/journalEvent'
import type { KeyboardEvent, ReactNode } from 'react'

type Props = {
  sessionId: string
  teamId: string
  onOpenLink: (url: string, external: boolean) => void
  onOpenSession: (sessionId: string) => void
  onOpenSideSession?: (sessionId: string) => void
  onReferenceWorkspaceFile?: (path: string) => void
  /** Opens the conversation in the main pane at the message asking this question. */
  onOpenRequest: (sessionId: string, target?: JournalChatTarget) => void
  requests: SessionInputRequest[]
  requestsLoaded: boolean
  requestsFailed: boolean
  /** Drawn first, above everything the chat did: a Bot chat's card of the Bot. With it, no Changes. */
  lead?: ReactNode
  /** Drawn after a Bot's instructions: what the Bot may use. */
  access?: ReactNode
  /** The panel's accessible name; by default "Task summary". */
  label?: string
  groupAgents?: ChannelAgent[]
  groupTitle?: string
  groupRoutineBots?: { sessionId: string; title: string }[]
  /** Closes the panel; by default this pane's Task summary. */
  onClose?: () => void
  onOpen?: () => void
  sidebarOwner?: string
  sidebarAgents?: ChannelAgent[]
  /** What a press outside the floating panel does; by default onClose. */
  onDismiss?: () => void
}

// Matches `.t-summary-slot-out` in styles/session.css.
const CLOSE_MS = 300

/** The panel beside the transcript, mounted while open and while it slides shut. */
export function ChatSummaryPanel({
  open,
  onClose,
  onOpen,
  onDismiss,
  sidebarOwner,
  sidebarAgents,
  ...props
}: Props & { open: boolean }) {
  const paneId = usePaneId()
  const sidebar = useConversationSidebar()
  const unified = Boolean(sidebar && sidebarOwner)
  const active = unified && sidebar?.owner === sidebarOwner
  const callbacks = useRef({ onOpen, onClose })

  useLayoutEffect(() => {
    callbacks.current = { onOpen, onClose }
  }, [onOpen, onClose])
  const register = sidebar?.register
  const kind = props.groupAgents ? 'Group' : props.lead ? 'Agent' : 'Task'

  useLayoutEffect(() => {
    if (!active || !register || !sidebarOwner) return

    return register({
      owner: sidebarOwner,
      sessionId: props.sessionId,
      kind,
      open,
      agents: sidebarAgents,
      openDetails: () => (callbacks.current.onOpen ?? (() => setChatSummaryOpen(paneId, true)))(),
      closeDetails: () =>
        (callbacks.current.onClose ?? (() => setChatSummaryOpen(paneId, false)))(),
    })
  }, [active, register, sidebarOwner, props.sessionId, kind, open, sidebarAgents, paneId])
  const [mounted, setMounted] = useState(open)

  if (open && !mounted) setMounted(true)

  useEffect(() => {
    if (open || !mounted) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setMounted(false), reduced ? 0 : CLOSE_MS)

    return () => window.clearTimeout(timer)
  }, [open, mounted])

  const close = onClose ?? (() => setChatSummaryOpen(paneId, false))

  if (unified)
    return active && open && sidebar?.detailsVisible && sidebar.target
      ? createPortal(
          <SummaryBody
            {...props}
            sidebarOwner={sidebarOwner}
            onClose={close}
            onDismiss={onDismiss ?? close}
            closing={false}
            inline
          />,
          sidebar.target,
        )
      : null

  return mounted ? (
    <SummaryBody
      {...props}
      sidebarOwner={sidebarOwner}
      onClose={close}
      onDismiss={onDismiss ?? close}
      closing={!open}
    />
  ) : null
}

function Skeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      {[88, 52, 140].map((height) => (
        <div
          key={height}
          style={{ height }}
          className="animate-pulse rounded-xl bg-state-selected motion-reduce:animate-none"
        />
      ))}
    </div>
  )
}

/** Files the agent handed over; a click saves one, as the card in the transcript does. */
function OutputsSection({
  files,
  teamId,
  sessionId,
}: {
  files: OutputFile[]
  teamId: string
  sessionId: string
}) {
  async function download(file: OutputFile) {
    const { groupId, fileId, fileName } = file

    try {
      const saved = await api.fileTransferDownloadOne({
        teamId,
        sessionId,
        groupId,
        fileId,
        fileName,
      })

      if (saved.saved) toast.success(t('Saved'), fileName)
    } catch (error) {
      toast.apiError(t('Download failed'), error)
    }
  }

  return (
    <SummarySection title={t('Outputs')}>
      {files.map((file) => {
        const [name, extension] = splitFileName(file.fileName)

        return (
          <SummaryRow
            key={file.fileId}
            icon={file.image ? <ImageIcon className="size-3.5" /> : <File className="size-3.5" />}
            label={name}
            labelEnd={extension}
            title={t('Download {name}', { name: file.fileName })}
            onClick={() => void download(file)}
          />
        )
      })}
    </SummarySection>
  )
}

/** A Bot's standing instructions in full, which its transcript only shows clipped. */
function BotInstructionsSection({
  conversation,
  teamId,
  inline,
}: {
  conversation?: AgentConversation
  teamId: string
  inline?: boolean
}) {
  const [draft, setDraft] = useState<string>()
  const [saving, setSaving] = useState(false)
  const client = useQueryClient()

  if (!conversation?.avatar) return null
  const canEdit = conversation.isOwner === true && usesWorkspaceClient
  const text = conversation.instructions ?? ''
  const save = async () => {
    if (draft === undefined || saving || !canEdit) return
    setSaving(true)
    try {
      const { instructions } = await request<{ instructions: string }>(
        withQuery(
          `/agent/conversations/${encodeURIComponent(conversation.sessionId)}/bot-instructions`,
          { teamId },
        ),
        'PATCH',
        { instructions: draft },
      )
      const queryKey = queryKeys.agentSessions(teamId)

      await client.cancelQueries({ queryKey })
      client.setQueryData<AgentConversation[]>(queryKey, (rows) =>
        rows?.map((row) =>
          row.sessionId === conversation.sessionId ? { ...row, instructions } : row,
        ),
      )
      void client.invalidateQueries({ queryKey })
      setDraft(undefined)
    } catch (error) {
      toast.apiError(t('Could not save instructions'), error)
    } finally {
      setSaving(false)
    }
  }

  if (draft !== undefined)
    return (
      <div className="px-2">
        <textarea
          autoFocus
          rows={5}
          aria-label={t('Bot instructions')}
          maxLength={8000}
          disabled={saving}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation()
              if (!saving) setDraft(undefined)
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              void save()
            }
          }}
          className="w-full resize-y rounded-2xl bg-transparent px-3 py-2.5 text-[13px] leading-5 text-main ring-1 ring-line-control outline-none focus:ring-line-active"
        />
        <div className="mt-1 flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(undefined)}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      </div>
    )
  if (inline)
    return canEdit ? (
      <button
        type="button"
        onClick={() => setDraft(text)}
        aria-label={t('Edit instructions')}
        className={`group relative rounded-2xl px-4 py-2.5 text-center text-[13px] leading-5 hover:bg-state-hover ${text ? 'text-secondary' : 'text-tertiary'}`}
      >
        <span className="line-clamp-3 whitespace-pre-wrap break-words">
          {text || t('Add instructions…')}
        </span>
        <Pencil className="absolute right-2 top-2 size-3 text-tertiary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
      </button>
    ) : text ? (
      <p className="whitespace-pre-wrap break-words px-4 text-center text-[13px] text-secondary">
        {text}
      </p>
    ) : null

  return (
    <SummarySection title={t('Bot instructions')}>
      {text ? (
        <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words px-2 text-[13px] leading-5 text-main">
          {text}
        </p>
      ) : (
        <Empty compact icon={<ScrollText />} title={t('No instructions yet')} />
      )}
    </SummarySection>
  )
}

/**
 * Esc inside the panel closes it and hands focus back to the toggle that opened it. A dialog it
 * opened sits in a portal: its Esc bubbles here through React, but closes only the dialog.
 */
function closeOnEscape(event: KeyboardEvent, root: HTMLElement | null, close: () => void) {
  if (event.key !== 'Escape' || event.defaultPrevented) return
  if (!event.currentTarget.contains(event.target as Node)) return
  event.preventDefault()
  close()
  root?.closest(PANE)?.querySelector<HTMLElement>(TOGGLE)?.focus()
}

/** What this chat did and what it runs on. A block appears only when it has something. */
function SummaryBody({
  sessionId,
  sidebarOwner,
  teamId,
  onOpenLink,
  onOpenSession,
  onOpenSideSession,
  onReferenceWorkspaceFile,
  onOpenRequest,
  requests,
  requestsLoaded,
  requestsFailed,
  lead,
  access,
  label,
  groupAgents,
  groupTitle,
  groupRoutineBots,
  onClose: close,
  onDismiss: dismiss,
  closing,
  inline = false,
}: Props & { onClose: () => void; onDismiss: () => void; closing: boolean; inline?: boolean }) {
  const paneId = usePaneId()
  const rootRef = useRef<HTMLElement>(null)
  const frameRef = useRef<HTMLSpanElement>(null)
  const docked = useChatSummaryDocked(paneId)
  const select = (request: SessionInputRequest) => {
    const { id, question, options } = request.inputRequest

    close()
    onOpenRequest(request.sessionId, { toolCallId: id, question, options })
  }
  const { loaded, conversation, threads, outputs } = useChatSummary(sessionId, teamId)
  // The lists that listed these threads published their states to the shared store.
  const runtimeStates = useAgentRuntimeStates()
  const originId = conversation?.projectFork?.sourceSessionId ?? conversation?.parentSessionId
  const origin = useAgentSessions(teamId).data?.find((row) => row.sessionId === originId)
  const subAgents = subAgentsOf(threads, runtimeStates)
  const triggerHome = summaryTriggerHome(sessionId, conversation)
  const changes = changesOf(conversation?.linkedResources ?? [])
  const background = shellsFromRuntimeState(runtimeStates.get(sessionId))
  const { floating, style } = useSummaryPlacement(frameRef, false, docked)

  useDismissOutside(rootRef, dismiss, !inline && floating && !closing)

  const content = (
    <>
      {groupAgents ? (
        <>
          {inline && (
            <GroupHero
              title={groupTitle || conversation?.title || t('Group Chat')}
              agents={groupAgents}
            />
          )}
          {lead}

          <ChatSummaryGoals teamId={teamId} sessionId={sessionId} groupAgents={groupAgents} />
          <ChatSummaryTriggers
            onOpenSession={onOpenSession}
            key={`${teamId}:${sessionId}`}
            teamId={teamId}
            sessionId={sessionId}
            canCreateHeartbeat={Boolean(groupRoutineBots?.length)}
            groupRoutineBots={groupRoutineBots}
          />
        </>
      ) : (
        <>
          {lead}
          {inline && lead && (
            <BotInstructionsSection
              key={sessionId}
              conversation={conversation}
              teamId={teamId}
              inline={inline}
            />
          )}
          {inline && !lead && (
            <header className="relative flex shrink-0 flex-col items-center px-4 pt-5 pb-2 text-center">
              {conversation && (
                <div className="absolute top-0 right-0">
                  <ChatSummaryTaskActions conversation={conversation} teamId={teamId} compact />
                </div>
              )}
              <span className="relative flex size-[72px] items-center justify-center rounded-[22px] bg-[rgba(var(--color-text-base),0.05)]">
                {conversation ? (
                  <AgentProviderIcon provider={conversation.agentRuntime} className="size-9" />
                ) : (
                  <ListTodo className="size-8 text-tertiary" />
                )}
                {conversation && (
                  <span
                    className={`absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-[3px] ring-[rgb(var(--color-surface-sheet))] ${runtimeTurnActive(runtimeStates.get(sessionId)) ? 'bg-success' : 'bg-line-control'}`}
                  />
                )}
              </span>
              <h2 className="mt-3 line-clamp-2 w-full text-[17px] font-semibold text-main">
                {conversation?.title || t('Task')}
              </h2>
              <p className="text-[12px] text-tertiary">
                {[
                  threadRuntimeName(conversation?.agentRuntime, conversation?.runtimeLabel),
                  conversation &&
                    (runtimeTurnActive(runtimeStates.get(sessionId)) ? t('Working') : t('Idle')),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {origin && (
                <button
                  type="button"
                  onClick={() => onOpenSession(origin.sessionId)}
                  className={`${chip} mt-3 max-w-full pl-1`}
                >
                  <AgentAvatar
                    agentId={origin.sessionId}
                    avatar={origin.avatar}
                    avatarBackground={origin.avatarBackground}
                    provider={origin.agentRuntime}
                    size={20}
                    showBadge={false}
                  />
                  <span className="truncate">
                    {conversation?.projectFork ? t('Forked from') : t('From')} {origin.title}
                  </span>
                </button>
              )}
            </header>
          )}
          <SessionInputQueue
            teamId={teamId}
            requests={requests}
            loaded={requestsLoaded}
            failed={requestsFailed}
            onSelect={select}
          />
          {!inline && conversation && (
            <ChatSummaryTaskActions conversation={conversation} teamId={teamId} />
          )}
          {conversation?.isOwner === true &&
            conversation.workspace?.computer &&
            (!conversation.workspace.state || conversation.workspace.state === 'ready') && (
              <ProjectWorkspaceSection
                key={workspaceBindingKey({
                  path: conversation.workspace.path,
                  workspaceId: conversation.workspace.workspaceId,
                  computer: conversation.workspace.computer,
                })}
                teamId={teamId}
                sessionId={sessionId}
                path={conversation.workspace.path}
                projectId={conversation.workspace.projectId}
                workspaceId={conversation.workspace.workspaceId}
                computer={conversation.workspace.computer}
                scratch={Boolean(conversation.workspace.scratchId)}
                onReference={onReferenceWorkspaceFile}
                projectFork={conversation.projectFork}
                parentSessionId={conversation.parentSessionId}
                canFork={!conversation.avatar && conversation.kind !== 'channel'}
                onOpenSession={onOpenSession}
                onOpenSideSession={onOpenSideSession}
                onOpenLink={(url) => onOpenLink(url, false)}
              />
            )}
          {!inline && (
            <BotInstructionsSection
              key={sessionId}
              conversation={conversation}
              teamId={teamId}
              inline={inline}
            />
          )}
          {!inline && access}
          {background.length > 0 && <BackgroundTasksSection shells={background} />}
          <ChatSummaryGoals teamId={teamId} sessionId={sessionId} />
          <ChatSummaryTriggers
            currentChatId={sidebarOwner ?? sessionId}
            onOpenSession={onOpenSession}
            key={`${teamId}:${triggerHome}`}
            teamId={teamId}
            sessionId={triggerHome}
            canCreateHeartbeat={conversation?.kind !== 'channel' && conversation?.isOwner === true}
            isPersonalLocalComputer={Boolean(
              conversation?.runtimeId?.startsWith('local_') &&
                !conversation.runtimeLabel?.toLowerCase().includes('vps') &&
                !conversation.runtimeLabel?.toLowerCase().includes('box'),
            )}
          />
          {inline && access}
          {!loaded && <Skeleton />}
          {/* A Bot's details leave out a Task's pull requests and issues. */}
          {changes.length > 0 && !lead && (
            <ChangesSection sessionId={sessionId} changes={changes} onOpen={onOpenLink} />
          )}
          {subAgents.length > 0 && (
            <SubAgentsSection subAgents={subAgents} onOpen={onOpenSession} />
          )}
          {outputs.length > 0 && (
            <OutputsSection files={outputs} teamId={teamId} sessionId={sessionId} />
          )}
          {/* A Task's first reply fills it; a Bot's card already stands in. */}
          {loaded && !conversation && !lead && (
            <Empty
              icon={<ListTodo />}
              title={t('Nothing here yet')}
              note={t(
                'Pull requests, sub-tasks and files from this task appear here after its first reply.',
              )}
            />
          )}
        </>
      )}
    </>
  )

  if (inline)
    return (
      <div
        className="secondary-summary ssr-stack flex min-h-0 flex-1 flex-col overflow-y-auto pb-6 pt-3"
        onKeyDown={(event) => closeOnEscape(event, frameRef.current, close)}
      >
        {content}
      </div>
    )

  const panel = (
    <aside
      ref={rootRef}
      aria-label={label ?? t('Task summary')}
      inert={closing}
      onKeyDown={(event) => closeOnEscape(event, frameRef.current, close)}
      style={style}
      data-origin="top-right"
      className={panelClass(floating, closing, false)}
    >
      {content}
    </aside>
  )

  return (
    // Beside the transcript the slot's width grows and shrinks so the transcript
    // reflows with the panel. Floating, the panel is a popover under the
    // titlebar toggle, above the header's fade, so it renders at the root.
    <div className={slotClass(floating, closing, false)}>
      <span ref={frameRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {floating ? createPortal(panel, document.body) : panel}
    </div>
  )
}

function GroupHero({ title, agents }: { title: string; agents: ChannelAgent[] }) {
  const online = agents.filter(
    (agent) => agent.presence && agent.presence.state !== 'offline',
  ).length

  return (
    <>
      <header className="flex shrink-0 flex-col items-center px-4 pt-5 pb-2 text-center">
        <div className="flex -space-x-5">
          {agents.length === 0 && (
            <span className="flex size-[72px] items-center justify-center rounded-[22px] bg-[rgba(var(--color-text-base),0.05)]">
              <Users className="size-8 text-tertiary" />
            </span>
          )}
          {agents.slice(0, 3).map((agent) => (
            <span key={agent.sessionId} className="flex rounded-full bg-surface-sheet p-[3px]">
              <span
                className="flex rounded-full p-1.5"
                style={{
                  background: `rgba(var(--color-avatar-${agent.avatarBackground && agent.avatarBackground !== 'none' ? agent.avatarBackground : 'slate'}),0.3)`,
                }}
              >
                <AgentAvatar
                  agentId={agent.sessionId}
                  avatar={agent.avatar}
                  avatarBackground={agent.avatarBackground}
                  provider={agent.provider}
                  size={60}
                  showBadge={false}
                />
              </span>
            </span>
          ))}
          {agents.length > 3 && (
            <span className="z-10 flex size-[78px] items-center justify-center rounded-full bg-surface-sheet p-1 text-[15px] font-semibold text-secondary">
              +{agents.length - 3}
            </span>
          )}
        </div>
        <h2 className="mt-2 w-full truncate text-[17px] font-semibold text-main">{title}</h2>
        <p className="text-[12px] text-tertiary">
          {agents.length
            ? `${agents.length} ${t('Bots')} · ${online} ${t('online')}`
            : t('No Bots yet')}
        </p>
      </header>
      <Section id="members" title={t('Bots')} count={agents.length}>
        {agents.length === 0 ? (
          <Empty
            compact
            icon={<Bot />}
            title={t('No Bots yet')}
            note={t('Bots added to this group show here.')}
          />
        ) : (
          <ul>
            {agents.map((agent) => (
              <Row
                key={agent.sessionId}
                icon={
                  <span className="relative">
                    <AgentAvatar
                      agentId={agent.sessionId}
                      avatar={agent.avatar}
                      avatarBackground={agent.avatarBackground}
                      provider={agent.provider}
                      size={24}
                      showBadge={false}
                    />
                    {agent.presence && <LiveDot live={agent.presence.state !== 'offline'} />}
                  </span>
                }
                title={agent.title}
                note={[
                  threadRuntimeName(agent.provider, undefined),
                  agent.presence && presenceLabel(agent.presence),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                muted={agent.presence?.state === 'offline'}
              />
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}
