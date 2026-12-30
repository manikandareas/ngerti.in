import clsx from 'clsx'

import { agentSessionUrl } from '../sessionUrl'

import { jumpTo } from './jumpTo'

import type { AgentMessageReply, ChannelAgent } from '../../../api'

/**
 * The message a reply answers, at the top of the reply's own bubble: its
 * author, then two lines of it. Clicking it goes there when it is in the chat.
 */
export function ReplyQuote({
  reply,
  mine,
  agent,
  teamId,
}: {
  reply: AgentMessageReply
  mine: boolean
  agent?: ChannelAgent
  teamId?: string
}) {
  const { id } = reply
  const text =
    teamId && agent && reply.text.includes('?mention=bot')
      ? reply.text.replaceAll(
          `${agentSessionUrl(teamId, agent.sessionId)}?mention=bot`,
          () => `@${agent.title}`,
        )
      : reply.text

  return (
    <button
      type="button"
      title={text}
      disabled={!id}
      onClick={() => id && jumpTo(id)}
      className={clsx(
        'chat-reply-quote cb-quote my-0.5 flex w-full min-w-0 items-baseline gap-1.5 py-0.5 pr-1 pl-2 text-left text-[12.5px] leading-[17px]',
        mine ? 'text-inherit' : 'text-secondary',
      )}
    >
      <span className="cb-quote-name shrink-0 max-w-[45%] truncate font-semibold opacity-90">
        {reply.authorName}
      </span>
      <span className="min-w-0 flex-1 line-clamp-2 [overflow-wrap:anywhere] opacity-75">
        {text}
      </span>
    </button>
  )
}
