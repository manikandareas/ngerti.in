import { useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { projectName } from '../../../lib/taskProjects'

import { Composer } from './Composer'
import { AgentHomeAnimation, DelayedPanelReveal } from './homeAnimation'
import { HomeGithubButton } from './HomeGithubButton'
import { homeGreeting } from './textUtils'
import { useEntranceCount } from './useEntranceCount'

import type { ComposerSend } from './composerMentionChips'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentPromptSeed } from './model'
import type { RuntimeControl } from './RuntimeSelector'
import type { LocalAgentSessionInfo } from '../../../api'
import type { ReactNode } from 'react'

export function AgentHomePage({
  onSend,
  onStop,
  credentialSelector,
  runtimeControl,
  newConversationModelControl,
  bypassControl,
  pendingSeed,
  onSeedConsumed,
  autoFocusComposer = false,
  dropRegisterRef,
  teamId,
  draftKey,
  shown = true,
  newChatRequest = 0,
  userName,
  project,
  projectTitle,
  projectControl,
  onImportSession,
  isTeamAdmin = false,
}: {
  onSend: ComposerSend
  onStop: () => void
  credentialSelector?: CredentialSelectorControl
  runtimeControl?: RuntimeControl
  /** Default-model picker for the runtime this conversation will start on —
   *  there is no session yet to read a live model list from. */
  newConversationModelControl?: ReactNode
  bypassControl?: { active: boolean; onSelect: (bypass: boolean) => void }
  pendingSeed?: AgentPromptSeed | null
  onSeedConsumed?: () => void
  autoFocusComposer?: boolean
  dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
  /** Whether the page is in view; each time it comes back, the entrance replays. */
  shown?: boolean
  newChatRequest?: number
  /** Scopes the composer's mentions. Undefined outside a team. */
  teamId?: string
  /** Where the composer's unsent text is kept; see newChatDraftKey. */
  draftKey?: string
  /** The signed-in user's display name, greeted by its first word. */
  userName?: string
  /** The project the task starts in, named instead of the greeting. */
  project?: string | null
  projectTitle?: string
  projectControl?: ReactNode
  /** Continue a local Claude Code / Codex session on the selected agent. */
  onImportSession?: (session: LocalAgentSessionInfo) => void
  /** Administrators can make their home layout the team default. */
  isTeamAdmin?: boolean
  /** Opens a conversation picked from a home card. */
  onOpenNgertiinLink?: (href: string) => boolean
  onOpenConversation?: (sessionId: string, title: string) => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [starter, setStarter] = useState<AgentPromptSeed | null>(null)
  const starterNonce = useRef(0)

  useLayoutEffect(() => {
    if (shown && scrollRef.current) scrollRef.current.scrollTop = 0
  }, [shown, newChatRequest])

  const entranceKey = useEntranceCount(shown)
  const onConnectAgent = runtimeControl?.onConnectAgent

  return (
    // A size container, so the block above can measure half of what is visible.
    <div
      ref={scrollRef}
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin selectable [container-type:size]"
    >
      <div className="flex min-h-full flex-col px-6 pb-8">
        {/* Exactly half the visible height, bottom-aligned: the composer's
            bottom edge sits on the page's middle, and everything else hangs
            below it and scrolls. */}
        <div className="mx-auto flex min-h-[50cqh] w-full max-w-[820px] flex-col justify-end">
          <AgentHomeAnimation
            key={`${entranceKey}:${project ?? ''}`}
            title={
              project
                ? t('New task in {name}', { name: projectTitle ?? projectName(project) })
                : homeGreeting(userName)
            }
          />
          <DelayedPanelReveal replayKey={entranceKey}>
            <div className="relative z-10">
              {projectControl}
              <Composer
                variant="hero"
                newChat
                onSend={onSend}
                onStop={onStop}
                credentialSelector={credentialSelector}
                runtimeControl={runtimeControl}
                newConversationModelControl={newConversationModelControl}
                bypassControl={bypassControl}
                pendingSeed={pendingSeed ?? starter}
                onSeedConsumed={pendingSeed ? onSeedConsumed : () => setStarter(null)}
                autoFocus={autoFocusComposer && shown}
                dropRegisterRef={dropRegisterRef}
                draftKey={draftKey}
                onImportSession={onImportSession}
                mentionScope={teamId ? { teamId } : undefined}
              />
            </div>
          </DelayedPanelReveal>
        </div>
        <div className="mx-auto w-full max-w-[820px] pb-3">
          <DelayedPanelReveal replayKey={entranceKey}>
            <div className="flex flex-wrap justify-center gap-1.5 py-3">
              {[
                t('Fix a failing test'),
                t('Review my last PR'),
                t('Explain this repo'),
                t('Write a migration'),
              ].map((text) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => setStarter({ text, nonce: Date.now() + ++starterNonce.current })}
                  className="tt-chip rounded-full px-3 py-1 text-[12.5px] text-secondary hover:bg-state-hover hover:text-main"
                >
                  {text}
                </button>
              ))}
            </div>
            {teamId && isTeamAdmin && !onConnectAgent && !runtimeControl?.loading && (
              <HomeGithubButton teamId={teamId} />
            )}
          </DelayedPanelReveal>
        </div>
      </div>
    </div>
  )
}
