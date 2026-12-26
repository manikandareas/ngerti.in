import { t } from '../../i18n'
import { useScopedRuntimeStates } from '../../lib/agentRuntimeStates'
import { chatTyping } from '../../lib/runtimeExecution'
import { AgentAvatar } from '../agent/AgentAvatar'

import type { ChannelAgent } from '../../api'

/**
 * iMessage-style work dots for the private Bot, or a group agent replying here.
 * Only group readers wait a beat, since they may have nothing to say.
 */
export function Typing({
  agents,
  channelId,
  botId,
  pendingPost,
}: {
  agents: ChannelAgent[]
  channelId: string
  botId?: string
  pendingPost?: boolean
}) {
  const states = useScopedRuntimeStates(agents.map((agent) => agent.sessionId))

  // Closed rows take no room: each open one brings its own gap.
  return (
    <div className="-mt-3">
      {agents.map((agent) => {
        const snapshot = states.get(agent.sessionId)
        const direct = agent.sessionId === botId
        const open = String(chatTyping(snapshot, channelId, direct, pendingPost))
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
                aria-label={t('{name} is thinking', { name: agent.title })}
              >
                <AgentAvatar
                  agentId={agent.sessionId}
                  avatar={agent.avatar}
                  avatarBackground={agent.avatarBackground}
                  provider={agent.provider}
                  size={28}
                  looping
                />
                <div className="cb-bubble cb-has-tail flex items-center gap-1 px-4 py-3 text-tertiary">
                  {[0, 160, 320].map((delay) => (
                    <span
                      key={delay}
                      className="cb-dot"
                      style={{ animationDelay: `${String(delay)}ms` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
