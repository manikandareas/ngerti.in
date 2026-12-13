import { workspaceAgent } from './workspace-agent.ts'
import { stageWorkspaceFile } from './workspace-attachments.ts'
import { workspaceDesktopBridge } from './workspace-oauth.ts'

import type { LocalAgentSessionInfo } from './api/app-types'

export function stageLocalSessionAttachment(session: LocalAgentSessionInfo) {
  const reader = workspaceDesktopBridge()?.localSessions

  if (!reader) return session.path

  const name = session.path.split(/[\\/]/).at(-1) || 'session.jsonl'

  return stageWorkspaceFile(`${session.source}:${session.id}`, name, async () => {
    const blob = await reader('attach', session.source, session.id)

    return new File([blob], name, { type: 'application/x-ndjson' })
  })
}

export const workspaceLocalSessions = {
  listLocalAgentSessions: async (source) => {
    const reader = workspaceDesktopBridge()?.localSessions

    if (!reader) throw new Error('Local sessions are unavailable in this workspace.')

    return reader('list', source)
  },
  agentImportLocalSession: async ({ source, id, teamId, runtimeId, agentRuntime }) => {
    const reader = workspaceDesktopBridge()?.localSessions

    if (!reader) throw new Error('Local sessions are unavailable in this workspace.')
    const { title, messages, dropped } = await reader('read', source, id)
    const sessionId = crypto.randomUUID()

    await workspaceAgent.agentSyncConversationTranscript({
      sessionId,
      teamId,
      runtimeId,
      agentRuntime,
      title,
      messages,
      import: true,
    })

    return { sessionId, title, messageCount: messages.length, dropped }
  },
} satisfies Pick<Window['api'], 'listLocalAgentSessions' | 'agentImportLocalSession'>
