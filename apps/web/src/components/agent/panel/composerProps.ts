import type { ComposerSend } from './composerMentionChips'
import type { ComposerRecall } from './composerRecall'
import type { CredentialSelectorControl } from './credentialSections'
import type { AgentPromptSeed } from './model'
import type { RuntimeControl } from './RuntimeSelector'
import type { useComposerMentions } from './useComposerMentions'
import type { ModelSession } from './useSessionConfig'
import type { ViewOnlyNotice } from './viewOnlyNotice'
import type { AgentConversation, AgentSlackThread, LocalAgentSessionInfo } from '../../../api'
import type { RuntimeExecution } from '../../../lib/runtimeExecution'
import type { ReactNode } from 'react'

export type ComposerProps = {
  variant?: 'compact' | 'hero'
  launchBlock?: string
  newChat?: boolean // a new chat fixes an unusable agent by picking another
  onSend: ComposerSend
  onStop: () => void
  /** Something is ahead of this person (canStopTurn); without it, what the runtime can cancel. */
  canStop?: boolean
  runtimeState?: RuntimeExecution
  executing?: boolean
  readOnly?: boolean
  /** While `readOnly`: the viewer's way on, beside the read-only copy. */
  readOnlyNotice?: ViewOnlyNotice
  activitySource?: AgentConversation['activitySource']
  slackThread?: AgentSlackThread | null
  credentialSelector?: CredentialSelectorControl
  setupAction?: ReactNode
  codeTools?: ReactNode
  runtimeControl?: RuntimeControl
  modelSession?: ModelSession
  /** Model settings for a conversation that does not exist yet. */
  newConversationModelControl?: ReactNode
  draftModels?: import('../../../api/session-config-types').SessionConfigOption['options']
  /** Authorization-mode picker for this conversation (Auto Mode ↔ Bypass
   *  Permissions) — absent when the conversation has no session yet. */
  bypassControl?: { active: boolean | undefined; onSelect: (bypass: boolean) => void }
  pendingSeed?: AgentPromptSeed | null
  onSeedConsumed?: () => void
  autoFocus?: boolean
  /** Docked sidebar variant: matches the left content card's larger radius. */
  sidebar?: boolean
  // Panel-level drag-and-drop: the whole chat panel is the drop zone.
  // The composer publishes an "attach these dropped files" handler here so the
  // panel can route a drop to whichever composer is currently visible.
  dropRegisterRef?: { current: ((dt: DataTransfer) => void) | null }
  /** Where this composer's unsent text is kept; see composerDraftKey. */
  draftKey?: string
  /** Continue a local Claude Code / Codex session on the selected agent. Only
   *  the new-conversation composer has one; elsewhere the session list keeps
   *  attaching the log as a file. */
  onImportSession?: (session: LocalAgentSessionInfo) => void
  /** Turns on @teammate mentions; with a session, mentioned outsiders get an
   *  invite prompt after sending. */
  mentionScope?: Parameters<typeof useComposerMentions>[2]
  placeholder?: string
  promptSuggestion?: string | null
  recall?: ComposerRecall
  agentMenu?: [boolean, (open: boolean) => void] // the panel's, for a failed turn's Switch runtime
}
