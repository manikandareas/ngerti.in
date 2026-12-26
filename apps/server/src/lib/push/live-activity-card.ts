import { notificationIdentity } from './notification-identity'
import { pixelFacePng } from './pixel-face-png'
import { truncate } from './turn-outcome'

import type {
  LiveActivityPhase,
  LiveActivitySession,
  LiveActivityStep,
} from './live-activity-store'
import type { PushConversation } from './notification-identity'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

// Rows on the card; the rest are counted.
export const LIVE_ACTIVITY_ROWS = 3
// Three titles and a face must stay under the 4 KB a push may carry.
export const TITLE_MAX_CHARS = 60

/** The status the app shows for this runtime state (iOS `AgentThreadBadge`). */
export function liveActivityPhase(state: SessionExecutionState): LiveActivityPhase {
  if (state.schemaVersion !== 2 || state.state === 'disconnected' || state.state === 'unsupported')
    return 'unavailable'
  if (state.phase === 'resume_disconnected') return 'stopped'
  if (state.requests?.some((request) => request.kind !== 'client-tool')) return 'approval'
  if (state.state === 'active' || state.phase === 'background_tools') return 'running'

  return 'done'
}

const STEPS = new Set<string>(['think', 'read', 'edit', 'execute', 'search', 'fetch'])

/** The kind of the newest running tool. Titles can hold a command or a path, so they stay out. */
export function liveActivityStep(state: SessionExecutionState): LiveActivityStep {
  const tool = state.tools?.findLast(
    (item) => item.status === 'in_progress' || item.status === 'pending',
  )

  if (!tool) return 'think'

  return STEPS.has(tool.kind ?? '') ? (tool.kind as LiveActivityStep) : 'other'
}

export const isActive = (phase?: LiveActivityPhase) =>
  !phase || phase === 'running' || phase === 'approval'
// An unavailable runtime may come back, and an ended card can no longer show it.
export const isFinished = (phase?: LiveActivityPhase) => phase === 'done' || phase === 'stopped'

/** Never let a task title or a first-message fallback escape onto the lock screen. */
export function activityTitle(
  conversation: Pick<PushConversation, 'workspace' | 'title' | 'firstMessage'>,
) {
  if (conversation.workspace?.projectId) return 'Ngertiin · Code'
  const title = conversation.title?.trim()

  return !title || title === conversation.firstMessage?.trim()
    ? 'Ngertiin'
    : truncate(title, TITLE_MAX_CHARS)
}

/** A card's row, with its Bot's avatar when a Bot runs it. */
export type CardSession = LiveActivitySession & { avatar?: string }

/** The props of `TurnActivity`, the same for both systems. A session
 *  registered before its run reported a phase is running. */
export function liveActivityCard(
  sessions: CardSession[],
  scope?: { server: string; accountId: string },
) {
  return {
    ...scope,
    sessions: sessions.slice(0, LIVE_ACTIVITY_ROWS).map((s, index) => ({
      id: s.sessionId,
      teamId: s.teamId ?? '',
      title: truncate(s.title ?? '', TITLE_MAX_CHARS),
      phase: s.phase ?? 'running',
      activity: s.step ?? 'think',
      ...(s.startedAt ? { startedAt: Math.floor(s.startedAt.getTime() / 1000) } : {}),
      ...(index === 0 && s.avatar ? { face: pixelFacePng(s.avatar) } : {}),
    })),
    more: Math.max(0, sessions.length - LIVE_ACTIVITY_ROWS),
    active: sessions.filter((s) => isActive(s.phase)).length,
  }
}

/** The content state expo-widgets reads. */
export const liveActivityState = (card: ReturnType<typeof liveActivityCard>) => ({
  name: 'TurnActivity',
  props: JSON.stringify(card),
})

export const withAvatar = (
  session: LiveActivitySession,
  conversation: PushConversation,
): CardSession => {
  const identity = notificationIdentity(conversation)

  // A saved row can predate a rename or contain an older client's message fallback.
  const safe = { ...session, title: activityTitle(conversation) }

  return identity.isBot && identity.avatar ? { ...safe, avatar: identity.avatar } : safe
}
