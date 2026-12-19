import clsx from 'clsx'

import { AgentAvatar } from './AgentAvatar'

import type { ChannelAgent } from '../../api'
import type { ReactNode } from 'react'

export type MessageAgent = Pick<
  ChannelAgent,
  'sessionId' | 'avatar' | 'avatarBackground' | 'provider'
>

/** The same 28px face and gap as an incoming channel bubble. */
export function AgentMessageRow({
  agent,
  task = false,
  className,
  children,
}: {
  agent: MessageAgent
  task?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <div className={clsx('flex min-w-0 items-end gap-2', className)}>
      <AgentAvatar
        agentId={agent.sessionId}
        avatar={agent.avatar}
        avatarBackground={agent.avatarBackground}
        provider={agent.provider}
        face={!task}
        size={28}
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
