import type { ChannelMention } from '../../api/agent-types'

/** Mentions not seen before; with nothing seen yet, the list is what was already there. */
export function freshMentions(
  seen: ReadonlySet<string> | null,
  mentions: readonly ChannelMention[],
): ChannelMention[] {
  return seen ? mentions.filter((mention) => !seen.has(mention.messageId)) : []
}

/** Keep currently displayed mentions and only the recent history of cleared ones. */
export function rememberMentionIds(seen: ReadonlySet<string> | null, mentions: readonly ChannelMention[]) {
  const current = new Set(mentions.map((mention) => mention.messageId))
  const history = [...(seen ?? [])].filter((id) => !current.has(id)).slice(-500)

  return new Set([...history, ...current])
}
