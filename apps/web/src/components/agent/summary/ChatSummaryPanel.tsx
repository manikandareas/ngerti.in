import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { useConversationSidebar } from '../../../app/workspace/ConversationSidebarContext'
import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'
import { setChatSummaryOpen } from '../../../lib/chatSummaryPanel'

import { SummaryBody } from './SummaryBody'

import type { SessionInputRequest } from './sessionInputRequests'
import type { ChannelAgent } from '../../../api/agent-types'
import type { JournalChatTarget } from '../../../lib/journalEvent'
import type { ReactNode } from 'react'

export type Props = {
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
  botIdentity?: ReactNode
  botRuntime?: ReactNode
  routineAction?: ReactNode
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
  const kind = props.groupAgents ? 'Group' : props.botIdentity || props.lead ? 'Agent' : 'Task'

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
  const keepWarm = open || (unified && Boolean(sidebar?.visible))
  const [mounted, setMounted] = useState(open)

  // The Bot profile and navigation also head a tool opened directly from chat.
  if (!mounted && (open || (active && props.botIdentity && sidebar?.tool))) setMounted(true)

  useEffect(() => {
    if (keepWarm || !mounted) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setMounted(false), reduced ? 0 : CLOSE_MS)

    return () => window.clearTimeout(timer)
  }, [keepWarm, mounted])

  const close = onClose ?? (() => setChatSummaryOpen(paneId, false))

  if (unified)
    return active && mounted && sidebar && sidebar.target
      ? createPortal(
          <SummaryBody
            {...props}
            sidebarOwner={sidebarOwner}
            onClose={close}
            onDismiss={onDismiss ?? close}
            closing={false}
            active={open && !sidebar.tool}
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
