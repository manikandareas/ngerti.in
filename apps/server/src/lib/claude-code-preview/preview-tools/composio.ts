import { tool } from 'ai'
import { z } from 'zod'
import { getConversationBySessionId, credentialSource } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import {
  listComposioConnections,
  publicConnection,
  selectedComposioConnection,
  composioToolCatalog,
  executeComposioConnection,
} from '@/lib/composio-connectors'
import { executeDraft } from '@/lib/agent/proactive-drafts'
import { assertProactiveMaySend } from '@/lib/agent/proactive-send'
import { labelField } from '@/lib/agent/tools-skilled/labeling'

import { previewRunStreamId } from '../run-frame-bridge'

import type { PreviewToolContext } from '../preview-tool-context'

export function composioTools(
  ctx: PreviewToolContext,
  runStreamId: (ctx: PreviewToolContext) => Promise<string | undefined> = previewRunStreamId,
) {
  async function selected() {
    const row = await getConversationBySessionId(ctx.sessionId)

    if (
      !row ||
      row.teamId !== ctx.teamId ||
      row.userId !== (ctx.conversationOwnerUserId ?? ctx.userId)
    )
      throw new AppError(404, 'not_found', 'Conversation not found')

    return (await credentialSource(row)).credentialAccess?.composioConnectionIds ?? []
  }

  return {
    connector_list: tool({
      description:
        'List connected apps and custom MCP servers explicitly attached to this conversation. Select the intended connection before searching its tools.',
      inputSchema: z.object({ label: labelField }),
      execute: async () => {
        const ids = await selected()

        return (await listComposioConnections(ctx.teamId, ctx.userId, true))
          .filter((r) => ids.includes(r._id.toHexString()))
          .map(publicConnection)
      },
    }),
    connector_search_tools: tool({
      description:
        'Find tools and input schemas for one selected connected app by name or use case.',
      inputSchema: z.object({
        label: labelField,
        connection_id: z.string(),
        query: z.string().max(200),
      }),
      execute: async ({ connection_id, query }) => {
        const row = await selectedComposioConnection(
          ctx.teamId,
          ctx.userId,
          connection_id,
          await selected(),
        )

        return composioToolCatalog(row, query)
      },
    }),
    connector_execute: tool({
      description:
        'Execute a tool found by connector_search_tools on the selected connected account. Respect user instructions and permissions. Do not retry a write automatically.',
      inputSchema: z.object({
        label: labelField,
        connection_id: z.string(),
        tool: z.string().min(1).max(200),
        arguments: z.record(z.string(), z.unknown()),
      }),
      execute: async ({ connection_id, tool, arguments: args }) => {
        const row = await selectedComposioConnection(
          ctx.teamId,
          ctx.userId,
          connection_id,
          await selected(),
        )
        const scope = {
          teamId: ctx.teamId,
          sessionId: ctx.sessionId,
          ownerId: ctx.conversationOwnerUserId ?? ctx.userId,
        }
        const streamId = ctx.turnKey ? await runStreamId(ctx).catch(() => undefined) : undefined

        if (!row.directMcp && tool.toUpperCase() === 'GMAIL_CREATE_EMAIL_DRAFT')
          return executeDraft({
            scope,
            actorId: ctx.userId,
            streamId,
            turnKey: ctx.turnKey,
            account: row.accountId,
            args,
            execute: async (slug, input) => {
              const current = await selectedComposioConnection(
                ctx.teamId,
                ctx.userId,
                connection_id,
                await selected(),
              )

              if (current.directMcp || current.accountId !== row.accountId)
                throw new AppError(403, 'draft_unavailable', 'The selected account has changed.')

              return executeComposioConnection(current, slug, input)
            },
          })
        await assertProactiveMaySend(scope, streamId, tool, ctx.userId, ctx.turnKey)

        return executeComposioConnection(row, tool, args)
      },
    }),
  }
}
