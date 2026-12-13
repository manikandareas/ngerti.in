import { resolveChannelFiles } from '@/lib/agent/channel-attachments'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isChannel, readChannelMessages } from '@/lib/agent/db/channels'
import { getTeamMembership } from '@/lib/identity'
import { placeOnConversationRuntime } from '../session-execution-state'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '../preview-tool-context'

/** A channel this conversation is in, in its team. Anything else reads as absent. */
export async function memberChannel(ctx: PreviewToolContext, id: string) {
  if (ctx.activeChannelId && ctx.activeChannelId !== id)
    throw new Error('This turn can only access its own chat.')
  if (ctx.groupRoutineChannelId && ctx.groupRoutineChannelId !== id)
    throw new Error('This Routine can only access its own Group Chat.')

  const channel = await getConversationBySessionId(id)

  if (
    !channel ||
    !isChannel(channel) ||
    channel.teamId !== ctx.teamId ||
    !channel.agentSessionIds?.includes(ctx.sessionId)
  )
    throw new Error('This conversation is not in that channel.')

  const self = await owner(ctx)

  if (self.chiefPrivate || channel.chiefPrivate) {
    const { activeRunForSession, runChannels } = await import('@/lib/agent/run-admission')
    const active = await activeRunForSession(self.userId, self.sessionId)
    const channels = active
      ? await runChannels({
          userId: self.userId,
          sessionId: self.sessionId,
          streamId: active.streamId,
        })
      : []
    const context = self.claudeCodePreviewContext
    const onboarding =
      self.botOnboarding === 'active' &&
      channel.chiefDestination &&
      !channels.length &&
      context?.activeTurnMessageId === 'bot-onboarding:' + self.sessionId &&
      context.activeTurnOrigin === 'trigger'

    if (
      channel.chiefPrivate &&
      (ctx.userId !== channel.userId ||
        self.userId !== channel.userId ||
        !active ||
        active.actorUserId !== ctx.userId ||
        active.streamId !== ctx.streamId ||
        !ctx.turnKey ||
        context?.activeTurnKey !== ctx.turnKey ||
        context.activeTurnStreamId !== active.streamId ||
        context.activeTurnKind !== 'ordinary' ||
        (!onboarding && (channels.length !== 1 || channels[0] !== id)))
    )
      throw new Error('This turn cannot access a private briefing chat.')
    if (!channel.chiefPrivate && channels.some((channelId) => channelId !== id))
      throw new Error('Keep private updates in their own chat.')
  }

  return { channel, self }
}

/** The agent acts as its owner, who must still be on the team. */
export async function owner(ctx: PreviewToolContext) {
  const self = await getConversationBySessionId(ctx.sessionId)

  if (!self || !(await getTeamMembership(self.userId, ctx.teamId)))
    throw new Error('This agent’s owner is no longer on the team.')

  return self
}

const FILES_NOTE =
  ' Files posted with a message are already on this runtime at the paths listed with it: open them with your own tools.'

/**
 * Puts the files posted with each message on this agent's runtime, as a
 * conversation's attachments are, and lists their local paths with it.
 */
export async function withFiles(
  channel: AgentConversation,
  self: AgentConversation,
  page: Awaited<ReturnType<typeof readChannelMessages>>,
) {
  if (!page.messages.some((message) => message.uploads)) return page
  const messages = await Promise.all(
    page.messages.map(async ({ uploads, ...message }) => {
      if (!uploads) return message
      try {
        const groups = await Promise.all(uploads.map((id) => resolveChannelFiles(channel, id)))
        const files = groups.flatMap((group) =>
          group.files.flatMap((file) =>
            file.downloadUrl && file.size != null
              ? [
                  {
                    name: file.fileName,
                    url: file.downloadUrl,
                    size: file.size,
                    ...(file.contentType ? { mimeType: file.contentType } : {}),
                  },
                ]
              : [],
          ),
        )
        const paths = await placeOnConversationRuntime(self, files, self.userId)

        return { ...message, files: files.map((file, i) => ({ name: file.name, path: paths[i] })) }
      } catch (error) {
        return { ...message, filesError: error instanceof Error ? error.message : String(error) }
      }
    }),
  )

  return { ...page, messages, note: page.note + FILES_NOTE }
}
