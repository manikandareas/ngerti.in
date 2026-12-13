import { emptyNavigation } from '../lib/app-routes/parseShared.ts'

import type { NavigationSnapshot } from '../lib/appRoutes.ts'
import type { MentionTarget } from '../lib/atlasLinkMention.ts'

export function navigationFromMentionTarget(target: MentionTarget): NavigationSnapshot | null {
  const scope = { kind: 'team' as const, teamId: target.teamId }

  if (target.type === 'agent-session') return emptyNavigation(scope, 'team.agent', { agentSessionId: target.sessionId })
  if (target.type === 'plan') return emptyNavigation(scope, 'team.inbox')

  return null
}
