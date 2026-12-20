import { useLayoutEffect, useRef } from 'react'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { t } from '../../../i18n'
import { projectName } from '../../../lib/taskProjects'

import { Composer } from './Composer'
import { DelayedPanelReveal } from './homeAnimation'
import { HomeGithubButton } from './HomeGithubButton'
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
  launchBlock,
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
  project,
  projectTitle,
  projectControl,
  onImportSession,
  isTeamAdmin = false,
}: {
  onSend: ComposerSend
  onStop: () => void
  credentialSelector?: CredentialSelectorControl
  launchBlock?: string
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
  const codeHost = useCodeHost()
  const scrollRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (shown && scrollRef.current) scrollRef.current.scrollTop = 0
  }, [shown, newChatRequest])

  const entranceKey = useEntranceCount(shown)
  const showGithub =
    teamId && isTeamAdmin && !runtimeControl?.onConnectAgent && !runtimeControl?.loading

  return (
    // Keep tall drafts scrollable without moving the surrounding workspace.
    <div
      ref={scrollRef}
      className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scrollbar-thin selectable [container-type:size]"
    >
      <div className="flex min-h-full flex-col px-4 pb-4 sm:px-6">
        <div
          className={
            codeHost
              ? 'mx-auto flex min-h-[60cqh] w-full max-w-[820px] flex-col justify-end pt-8'
              : 'mx-auto flex flex-1 w-full max-w-[720px] flex-col justify-center py-6'
          }
        >
          <DelayedPanelReveal replayKey={entranceKey} delayMs={0}>
            <div className="relative z-10">
              {codeHost && projectControl}
              <Composer
                variant="hero"
                taskHome={
                  codeHost
                    ? undefined
                    : {
                        title: project
                          ? t('New task in {name}', { name: projectTitle ?? projectName(project) })
                          : t('What should we work on today?'),
                        projectControl,
                        shown,
                      }
                }
                newChat
                onSend={onSend}
                onStop={onStop}
                credentialSelector={credentialSelector}
                launchBlock={launchBlock}
                runtimeControl={runtimeControl}
                newConversationModelControl={newConversationModelControl}
                bypassControl={bypassControl}
                pendingSeed={pendingSeed}
                onSeedConsumed={onSeedConsumed}
                autoFocus={autoFocusComposer && shown}
                dropRegisterRef={dropRegisterRef}
                draftKey={draftKey}
                onImportSession={onImportSession}
                mentionScope={teamId ? { teamId } : undefined}
              />
            </div>
          </DelayedPanelReveal>
        </div>
        {showGithub && (
          <div className="mx-auto w-full max-w-[820px] pb-3">
            <HomeGithubButton teamId={teamId} />
          </div>
        )}
      </div>
    </div>
  )
}
