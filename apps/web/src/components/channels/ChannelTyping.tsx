import { useEffect, useState } from 'react'
import { onWorkspaceAgentChanges, onWorkspaceReply } from '../../workspace-events'
import { t } from '../../i18n'
import { useScopedRuntimeStates } from '../../lib/agentRuntimeStates'
import { chatTyping } from '../../lib/runtimeExecution'
import { AgentAvatar } from '../agent/AgentAvatar'

import type { ChannelAgent } from '../../api'

// A new persisted Bot post remounts Typing, discarding its provisional text.
// Keep the last frame briefly while the committed post is on its way.
function useReplyPreview(teamId: string, channelId: string, botId?: string) {
  const [text, setText] = useState('')

  useEffect(() => {
    if (!botId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let current: string | undefined
    const clear = () => {
      clearTimeout(timer)
      current = undefined
      setText('')
    }
    const stop = onWorkspaceReply((reply) => {
      if (reply.teamId !== teamId || reply.sessionId !== channelId || reply.botId !== botId) return
      if (!reply.text && reply.id !== current) return
      clearTimeout(timer)
      if (!reply.text && !reply.posted) return clear()
      if (reply.text) {
        current = reply.id
        setText(reply.text)
      }
      timer = setTimeout(clear, reply.posted ? 800 : 5000)
    })
    const disconnect = onWorkspaceAgentChanges((event) => {
      if (event.teamId === teamId && event.connected === false) clear()
    })

    return () => {
      clearTimeout(timer)
      disconnect()
      stop()
    }
  }, [teamId, channelId, botId])

  return text
}

/**
 * iMessage-style work dots for the private Bot, or a group agent replying here.
 * Only group readers wait a beat, since they may have nothing to say.
 */
export function Typing({
  teamId,
  agents,
  channelId,
  botId,
  pendingPost,
}: {
  teamId: string
  agents: ChannelAgent[]
  channelId: string
  botId?: string
  pendingPost?: boolean
}) {
  const draft = useReplyPreview(teamId, channelId, botId)
  const states = useScopedRuntimeStates(agents.map((agent) => agent.sessionId))

  // Closed rows take no room: each open one brings its own gap.
  return (
    <div className="-mt-3">
      {agents.map((agent) => {
        const snapshot = states.get(agent.sessionId)
        const direct = agent.sessionId === botId
        const preview = direct && draft
        const open = String(
          Boolean(preview) || chatTyping(snapshot, channelId, direct, pendingPost),
        )
        const transitionDelay = !direct && open === 'true' ? '800ms' : '0ms'

        return (
          <div
            key={agent.sessionId}
            className={direct ? 't-collapse cb-typing-direct' : 't-collapse'}
            data-open={open}
            style={{ transitionDelay }}
            aria-hidden={open !== 'true'}
          >
            <div className="t-collapse-inner">
              <div
                className="cb cb-in cb-bot t-panel-slide flex origin-bottom-left items-end gap-2 pt-3 [--panel-translate-y:8px]"
                data-open={open}
                style={{ transitionDelay }}
                role="status"
                aria-label={preview ? undefined : t('{name} is thinking', { name: agent.title })}
              >
                <AgentAvatar
                  agentId={agent.sessionId}
                  avatar={agent.avatar}
                  avatarBackground={agent.avatarBackground}
                  provider={agent.provider}
                  size={28}
                  looping
                />
                {preview ? (
                  <div
                    className="cb-bubble cb-has-tail min-w-0 whitespace-pre-wrap break-words px-4 py-2"
                    aria-busy="true"
                  >
                    {preview}
                  </div>
                ) : (
                  <div className="cb-bubble cb-has-tail flex items-center gap-1 px-4 py-3 text-tertiary">
                    {[0, 160, 320].map((delay) => (
                      <span
                        key={delay}
                        className="cb-dot"
                        style={{ animationDelay: `${String(delay)}ms` }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
