import { proactiveTurnHidden } from '@/lib/agent/routine-heartbeat'

import { requestOwner } from './decision-requests'

import type { PreviewToolContext } from '../preview-tool-context'

/**
 * A proactive turn the server has not let speak yet: anything it shows the user
 * (a post, a question) would bypass the quiet gate until proactive_report accepts.
 */
export async function proactiveSilent(
  ctx: PreviewToolContext,
  runStreamId: (ctx: PreviewToolContext) => Promise<string | undefined>,
) {
  const streamId = await runStreamId(ctx).catch(() => {})

  return Boolean(
    streamId &&
      (await proactiveTurnHidden(
        { teamId: ctx.teamId, sessionId: ctx.sessionId, ownerId: requestOwner(ctx) },
        streamId,
      ).catch(() => null)),
  )
}
