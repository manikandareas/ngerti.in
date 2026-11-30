import { getMyTeams } from '@/lib/identity'
import { getCapabilities, toolResult } from '@/lib/mcp/protocol'
import { ngertiinAsk } from '@/routes/mcp/ask'
import { ngertiinCheck } from '@/routes/mcp/check'
import {
  ngertiinEvents,
  ngertiinListQueue,
  ngertiinListRuntimes,
  ngertiinRemoveQueued,
  ngertiinStop,
} from '@/routes/mcp/control'
import { ngertiinListCredentials, ngertiinUpdateCredentials } from '@/routes/mcp/credentials'
import { ngertiinFiles } from '@/routes/mcp/files'
import { ngertiinFindPrSessions } from '@/routes/mcp/resources'
import { ngertiinListSessions, ngertiinUpdateSession } from '@/routes/mcp/sessions'

import type { ToolHandler, ToolResult } from '@/lib/mcp/protocol'
import type { McpCallContext } from '@/routes/mcp/types'

async function ngertiinListTeams(ctx: McpCallContext): Promise<ToolResult> {
  const teams = await getMyTeams(ctx.userId)

  return toolResult({
    teams: teams.map((team) => ({
      team_id: team.id,
      name: team.name,
      role: team.role ?? null,
    })),
  })
}

// Bind the tool implementations to the authenticated caller for a single request.
export function toolsForContext(ctx: McpCallContext): Record<string, ToolHandler> {
  return {
    ngertiin_ask: (args) => ngertiinAsk(args, ctx),
    ngertiin_check: (args) => ngertiinCheck(args, ctx),
    ngertiin_list_teams: () => ngertiinListTeams(ctx),
    ngertiin_list_runtimes: (args) => ngertiinListRuntimes(args, ctx),
    ngertiin_list_sessions: (args) => ngertiinListSessions(args, ctx),
    ngertiin_events: (args) => ngertiinEvents(args, ctx),
    ngertiin_stop: (args) => ngertiinStop(args, ctx),
    ngertiin_list_queue: (args) => ngertiinListQueue(args, ctx),
    ngertiin_remove_queued: (args) => ngertiinRemoveQueued(args, ctx),
    ngertiin_update_session: (args) => ngertiinUpdateSession(args, ctx),
    ngertiin_list_credentials: (args) => ngertiinListCredentials(args, ctx),
    ngertiin_update_credentials: (args) => ngertiinUpdateCredentials(args, ctx),
    ngertiin_files: (args) => ngertiinFiles(args, ctx),
    ngertiin_find_pr_sessions: (args) => ngertiinFindPrSessions(args, ctx),
    ngertiin_capabilities: async () => toolResult(getCapabilities()),
  }
}
