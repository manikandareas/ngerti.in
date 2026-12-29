import { isPrivateDestination } from './chief-store'
import { fromOwner } from './db/channel-notes'
import { postText } from './db/channels'
import { agentConversations, agentMessages } from './db/shared'
import { parseMessageMetadata } from './message-metadata'
import { fenceUntrusted } from './untrusted-content'

import type { AgentConversation, AgentMessage } from './db/shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

import { redactSecretsSync } from '@/lib/secrets/scan'

const explicitBriefRequired = () =>
  new Error('Use a short explicit brief with only the authorized work and no credentials.')

function ownerText(post: AgentMessage | null, userId: string) {
  if (!post || post.excludedFromContext || post.parts.length !== 1) throw explicitBriefRequired()
  const metadata = parseMessageMetadata(post.metadata)

  if (
    metadata?.source !== 'ngertiin' ||
    !fromOwner(metadata, userId) ||
    metadata.unattested ||
    metadata.replyTo ||
    metadata.references?.length ||
    metadata.decision ||
    metadata.requestId ||
    metadata.mentions?.length
  )
    throw explicitBriefRequired()

  return postText(post.parts).trim()
}

function matchesTurn(bot: AgentConversation | null, ctx: PreviewToolContext, index: number) {
  if (!bot?.avatar || bot.archivedAt || bot.chiefPrivate || bot.isChiefOfStaff || bot.workspace)
    return false
  const context = bot.claudeCodePreviewContext

  return Boolean(
    context &&
    context.activeTurnKey === ctx.turnKey &&
    context.activeTurnStreamId === ctx.streamId &&
    context.activeTurnKind === 'ordinary' &&
    context.activeChannelId === ctx.activeChannelId &&
    !context.activeTaskReportId &&
    !context.sharedChannel &&
    context.workPostIndices?.includes(index),
  )
}

function eligibleRequest(ctx: PreviewToolContext, index: number) {
  return (
    (ctx.conversationOwnerUserId ?? ctx.userId) === ctx.userId &&
    !ctx.sharedChannel &&
    !ctx.groupRoutineChannelId &&
    ctx.streamId &&
    ctx.turnKey &&
    ctx.dmPostIndices?.includes(index)
  )
}

// Resolve one self-contained post by the authenticated turn's own index. Never
// use a title, model-supplied channel or quoted text to look up a private brief.
export async function ownerWorkBrief(
  ctx: PreviewToolContext,
  index: number | undefined,
  prompt: string,
) {
  const { userId, teamId, sessionId, activeChannelId: channelId } = ctx

  if (!channelId || index === undefined || !eligibleRequest(ctx, index))
    throw explicitBriefRequired()
  const [bot, dm, post] = await Promise.all([
    agentConversations().findOne(
      { userId, teamId, sessionId },
      {
        projection: {
          avatar: 1,
          claudeCodePreviewContext: 1,
          archivedAt: 1,
          chiefPrivate: 1,
          isChiefOfStaff: 1,
          workspace: 1,
        },
      },
    ),
    agentConversations().findOne({ userId, teamId, sessionId: channelId }),
    agentMessages().findOne({ userId, sessionId: channelId, index, role: 'user' }),
  ])

  if (
    !matchesTurn(bot, ctx, index) ||
    !isPrivateDestination(dm, { ownerId: userId, teamId }, sessionId) ||
    dm.chiefDestination
  )
    throw explicitBriefRequired()

  const text = ownerText(post, userId)
  const brief = fenceUntrusted('delegated-request', text, prompt)

  if (!text || brief.length > 3000 || redactSecretsSync(text) !== text)
    throw explicitBriefRequired()

  return brief
}
