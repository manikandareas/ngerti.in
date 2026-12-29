import { expect, spyOn, test } from 'bun:test'

import * as bus from './devices/local-runtime/bus'
import { onPrivateReplies, publishPrivateReply } from './dm-reply-events'

import type { ChangedAgentResource } from './conversation-change-types'

test('DM drafts stay ordered and private across subscriptions, and are not replayed', async () => {
  const local = bus.createLocalTunnelBus()
  const transport = spyOn(bus, 'tunnelBus').mockReturnValue(local)
  const scope = { teamId: 'team', ownerId: 'owner', sessionId: 'dm' }
  const draft = { ...scope, replyPreview: { botId: 'bot', id: 'draft', text: 'Hello' } }
  const end = { ...scope, replyPreview: { ...draft.replyPreview, text: '', posted: true as const } }
  const events: ChangedAgentResource[] = []
  const other: ChangedAgentResource[] = []
  const stop = [
    onPrivateReplies('team', 'owner', (event) => events.push(event)),
    onPrivateReplies('team', 'someone', (event) => other.push(event)),
    onPrivateReplies('other', 'owner', (event) => other.push(event)),
  ]

  try {
    publishPrivateReply(draft)
    publishPrivateReply(end)
    await Promise.resolve()
    expect(events).toEqual([draft, end])
    expect(other).toEqual([])
    stop[0]!()
    publishPrivateReply(draft)
    await Promise.resolve()
    stop.push(onPrivateReplies('team', 'owner', (event) => other.push(event)))
    await Promise.resolve()
    expect(events).toHaveLength(2)
    expect(other).toEqual([])
  } finally {
    for (const unsubscribe of stop) unsubscribe()
    transport.mockRestore()
  }
})
