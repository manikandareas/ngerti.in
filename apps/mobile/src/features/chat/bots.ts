// Who a row in the conversation list is: a Bot, a chat with one, a group, or a Bot's Task.
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'

type Row = AgentConversation

/** A Bot is a conversation with a face. The group chats it sits in are not Bots. */
export const isBot = (row: Row): boolean => Boolean(row.avatar) && row.kind !== 'channel'

export const isFlowTask = (row: Row) =>
  row.kind !== 'channel' &&
  !isBot(row) &&
  !row.workspace?.projectId &&
  (row.taskMode === 'flow' || !!row.delegation?.flow)

/** The first private chat can receive updates before the owner chooses an account. */
export const needsSetup = (bot: Row) =>
  bot.isChiefOfStaff === true && bot.botOnboarding === 'pending' && !bot.runtimeId

/** The Bot of a one-to-one chat, unless the chat began as a group. */
export function botOfChat({ kind, group, faces }: Row): string | undefined {
  if (kind !== 'channel' || group || faces?.length !== 1) return undefined

  return faces[0]?.agent && faces[0].id
}

/** The Bot a row belongs to: itself, the one it is a chat with, or the one it works under. */
export function botOf(row: Row, rows: ReadonlyMap<string, Row>): Row | undefined {
  const seen = new Set<string>()
  let at: Row | undefined = row

  while (at && !seen.has(at.sessionId)) {
    if (isBot(at)) return at
    seen.add(at.sessionId)
    at = rows.get(botOfChat(at) ?? at.parentSessionId ?? '')
  }

  return undefined
}

/** Where to talk to a Bot: its own chat when there is one. */
export const chatWith = (bot: string, rows: readonly Row[]): string =>
  rows.find((row) => botOfChat(row) === bot)?.sessionId ?? bot

export const isInterrupted = (row: Row): boolean =>
  row.runtimeState?.state === 'interrupted' || row.workspace?.state === 'failed'

export const isRunning = ({ activeRun, runtimeState }: Row): boolean =>
  Boolean(activeRun) ||
  (runtimeState?.state === 'active' && runtimeState.phase !== 'resume_disconnected')

/** `avatar` as the server keeps it: a recipe, a catalog name, or the address of a photo. */
export const faceFrom = (id: string, avatar?: string | null, background?: string | null): FaceOf =>
  avatar && /^https?:/.test(avatar)
    ? { avatar: id, photo: avatar }
    : { avatar: avatar ?? id, background }

export const faceOf = (row: Row): FaceOf =>
  faceFrom(row.sessionId, row.avatar, row.avatarBackground)

/** The Bots in a group. */
export const facesOf = ({ faces = [] }: Row): FaceOf[] =>
  faces.flatMap(({ id, agent }) =>
    agent ? [faceFrom(id, agent.avatar, agent.avatarBackground)] : [],
  )

export const byId = (rows: readonly Row[]): Map<string, Row> =>
  new Map(rows.map((row) => [row.sessionId, row]))

export type BotState = 'working' | 'asks' | 'idle'

/** What each Bot is doing. `asking` holds the conversations with a decision that waits. */
export function botStates(
  conversations: readonly Row[],
  asking: ReadonlySet<string>,
): Map<string, BotState> {
  const rows = byId(conversations)
  const states = new Map<string, BotState>()

  // A Bot's Task or chat at work is the Bot at work, and one that asks is the Bot asking.
  for (const row of conversations) {
    const bot = botOf(row, rows)?.sessionId

    if (!bot || row.archivedAt) continue
    if (asking.has(row.sessionId)) states.set(bot, 'asks')
    else if (isRunning(row) && states.get(bot) !== 'asks') states.set(bot, 'working')
  }

  return states
}
