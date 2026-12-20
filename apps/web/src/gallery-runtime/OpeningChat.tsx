import { useEffect, useState } from 'react'

import { ChannelMessage } from '../components/channels/ChannelPost'

import { openingText } from './firstChatSamples'
import { teamId, user } from './samples'
import { noop } from './transport'

import type { AgentPersistedMessage } from '../api'
import type { Links } from '../components/channels/ChannelPost'

const links: Links = { channelId: 'gallery-first-chat', renderLink: (_, children) => children }

// The server creates the opening post before the Bot responds. This example has no transport.
export function OpeningChat({ name, avatar }: { name: string; avatar?: string }) {
  const [sentAt] = useState(() => new Date().toISOString())
  const [replied, setReplied] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setReplied(true), 850)

    return () => clearTimeout(timer)
  }, [])
  const common = {
    at: Date.parse(sentAt),
    first: true,
    fresh: false,
    ownAgent: false,
    viewerId: user.id,
    teamId,
    links,
    onOpenSession: noop,
  }
  const opening: AgentPersistedMessage = {
    id: 'first-chat:gallery-bot',
    role: 'user',
    createdAt: sentAt,
    parts: [{ type: 'text', text: openingText(name) }],
    metadata: {
      version: 1,
      sender: { type: 'user', id: user.id, displayName: user.name },
      source: 'ngertiin',
      sentAt,
    },
  }
  const agent = { sessionId: 'gallery-bot', title: name, avatar, ownerId: user.id }
  const response: AgentPersistedMessage = {
    id: 'gallery-first-answer',
    role: 'user',
    createdAt: sentAt,
    parts: [
      {
        type: 'text',
        text: 'Aku bisa bantu menata workspace ini. Apa yang paling ingin kamu selesaikan minggu ini?',
      },
    ],
    metadata: {
      version: 1,
      sender: { type: 'agent', id: agent.sessionId, displayName: name },
      source: 'agent.thread',
      sourceSessionId: agent.sessionId,
      sentAt,
    },
  }

  return (
    <div className="space-y-4 text-sm" aria-live="polite">
      <ChannelMessage {...common} message={opening} />
      <div className="min-h-20">
        {replied ? (
          <ChannelMessage {...common} fresh message={response} agent={agent} />
        ) : (
          <span role="status" className="text-[13px] text-secondary">
            {name} sedang mengetik…
          </span>
        )}
      </div>
    </div>
  )
}
