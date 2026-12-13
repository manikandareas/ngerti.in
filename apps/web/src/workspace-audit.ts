import { auditQuery } from '../shared/audit-query.ts'

import { downloadWorkspaceZip } from './workspace-download.ts'
import { request, withQuery, workspaceError, workspaceFetch } from './workspace-request.ts'

import type { AgentAuditListArgs } from './api/agent-audit-types.ts'
import type { WindowAgentApi } from './api/window-agent.ts'

let downloads = new AbortController()

export function clearWorkspaceAuditDownloads() {
  downloads.abort()
  downloads = new AbortController()
}

export const workspaceAudit: Pick<
  WindowAgentApi,
  | 'agentGetJournal'
  | 'agentListJournalConversations'
  | 'agentListJournalEvents'
  | 'agentExportJournal'
> = {
  agentGetJournal: (id, teamId) =>
    request(withQuery(`/agent-journal/${encodeURIComponent(id)}`, { teamId })),
  agentListJournalConversations: (args) => request(auditQuery('conversations', args)),
  agentListJournalEvents: (args) => request(auditQuery('events', args)),
  async agentExportJournal(args: AgentAuditListArgs) {
    const signal = AbortSignal.any([downloads.signal, AbortSignal.timeout(120_000)])
    const path = auditQuery('events', args).replace('/agent-journal?', '/agent-journal/export?')
    const response = await workspaceFetch(`${path}&format=zip`, 'GET', undefined, signal)

    if (!response.ok) throw await workspaceError(response)
    const sessionCount = response.headers.get('x-audit-session-count')
    const eventCount = response.headers.get('x-audit-event-count')
    const fileCount = response.headers.get('x-audit-file-count')

    if ([sessionCount, eventCount, fileCount].some((value) => !value || !/^\d+$/.test(value))) {
      await response.body?.cancel()
      throw new Error('The audit download did not include its export summary')
    }
    const stamp = new Date()
      .toISOString()
      .replaceAll(':', '-')
      .replace(/\.\d{3}Z$/, 'Z')
    const fileName = `ngertiin-compliance-audit-${stamp}.zip`

    await downloadWorkspaceZip(response, fileName, signal)

    return {
      saved: true,
      path: fileName,
      sessionCount: Number(sessionCount),
      eventCount: Number(eventCount),
      fileCount: Number(fileCount),
    }
  },
}
