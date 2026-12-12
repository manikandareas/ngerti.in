import { verifiedTurn } from '@/lib/agent/verified-turn'

import { requestOwner } from './decision-requests'

import type { PreviewToolContext } from '../preview-tool-context'

/** Publication is reserved for verified ordinary turns. The server relays reports. */
export async function proactiveSilent(
  ctx: PreviewToolContext,
  runStreamId: (ctx: PreviewToolContext) => Promise<string | undefined>,
) {
  if (!ctx.turnKey) return true
  try {
    const turn = await verifiedTurn(
      { teamId: ctx.teamId, sessionId: ctx.sessionId, ownerId: requestOwner(ctx) },
      await runStreamId(ctx),
      ctx.userId,
      ctx.turnKey,
    )

    return turn?.kind !== 'ordinary'
  } catch {
    return true
  }
}
