import { randomUUID } from 'node:crypto'

import { isPrivateDestination } from './chief-store'
import { agentConversations } from './db/shared'
import { publishPrivateReply } from './dm-reply-events'
import { verifiedTurn } from './verified-turn'

import type { ReplyPreview } from './conversation-change-types'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

import { redactSecretsSync } from '@/lib/secrets/scan'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>
type Scope = { ownerId: string; teamId: string; sessionId: string }

function dmInput({ rawInput: input, title, status }: ToolUpdate) {
  if (status !== 'pending' || (title && title !== 'channel_post')) return
  if (!input || typeof input !== 'object' || !('text' in input) || typeof input.text !== 'string')
    return
  if (Object.keys(input).some((key) => !['text', 'replyTo', 'more', 'files'].includes(key)))
    return null

  // Keep the preview below the SSE queue limit even with JSON escapes.
  return input.text.slice(0, 2000)
}

function topLevel(update: ToolUpdate) {
  return !update.mcpToolId && !update.parentToolUseId && !update.subagent
}

export function dmReplyPreview(
  scope: Scope,
  channelId: string,
  turnKey: string,
  streamId: string,
  signal: AbortSignal,
) {
  const { ownerId, teamId, sessionId } = scope

  return replyUpdates(
    sessionId,
    signal,
    async () => {
      const [turn, channel, bot] = await Promise.all([
        verifiedTurn(scope, streamId, ownerId, turnKey),
        agentConversations().findOne({ sessionId: channelId, teamId, userId: ownerId }),
        agentConversations().findOne(
          {
            sessionId,
            teamId,
            userId: ownerId,
            'claudeCodePreviewContext.activeTurnKey': turnKey,
            'claudeCodePreviewContext.activeChannelId': channelId,
          },
          { projection: { claudeCodePreviewContext: 1 } },
        ),
      ])
      const context = bot?.claudeCodePreviewContext

      return Boolean(
        turn?.kind === 'ordinary' &&
        context?.workPostIndices?.length &&
        !context.activeTaskReportId &&
        !context.sharedChannel &&
        isPrivateDestination(channel, scope, sessionId) &&
        !channel.chiefDestination,
      )
    },
    (replyPreview) => {
      publishPrivateReply({ ownerId, teamId, sessionId: channelId, replyPreview })
    },
  )
}

// Only the explicit Pi reply tool declares public text. ACP also carries raw
// model output, other tools and nested calls, none of which belong in the DM.
export function replyUpdates(
  botId: string,
  signal: AbortSignal,
  allowed: () => Promise<boolean>,
  publish: (preview: ReplyPreview) => void,
) {
  let active: { call: string; id: string; text: string; sent: string } | undefined
  let checking = false
  let last = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false

  function end(posted = false) {
    clearTimeout(timer)
    timer = undefined
    const current = active

    active = undefined
    if (current?.sent) publish({ botId, id: current.id, text: '', ...(posted && { posted: true }) })
  }

  const abort = () => {
    end()
  }

  signal.addEventListener('abort', abort, { once: true })

  function schedule() {
    if (!active || checking || timer || active.text === active.sent) return
    timer = setTimeout(
      () => {
        timer = undefined
        const current = active

        if (!current || signal.aborted) return
        checking = true
        last = Date.now()
        void allowed()
          .catch(() => false)
          .then((ok) => {
            checking = false
            if (current === active && !signal.aborted) {
              if (!ok || redactSecretsSync(current.text) !== current.text) {
                end()

                return
              }
              current.sent = current.text
              publish({ botId, id: current.id, text: current.sent })
            }
            schedule()
          })
      },
      Math.max(0, last + 100 - Date.now()),
    )
  }

  return {
    observe(update: ToolUpdate) {
      if (closed || signal.aborted || !topLevel(update)) return
      if (update.status === 'pending' && update.title === 'channel_post' && !active)
        active = { call: update.toolCallId, id: randomUUID(), text: '', sent: '' }
      if (active?.call !== update.toolCallId) return
      if (update.status === 'completed' || update.status === 'failed') {
        end(update.status === 'completed')

        return
      }
      const text = dmInput(update)

      if (text === null) {
        end()

        return
      }
      if (!text?.trim() || !text.startsWith(active.text)) return
      active.text = text
      schedule()
    },
    close() {
      closed = true
      signal.removeEventListener('abort', abort)
      end()
    },
  }
}
