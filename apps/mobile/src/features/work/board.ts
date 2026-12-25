// One Board at a time: its columns with their cards, and moving a card.
import Storage from 'expo-sqlite/kv-store'
import { useCallback, useMemo, useState } from 'react'

import { useBoards, useConversations, useSession, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { byId } from '../chat/bots'

import { statusOf, write } from './routines'
import { botRef } from './timeline'

import type { BotRef } from './timeline'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { Server } from '../../api/servers'

/** A card as `GET /agent/boards/:id` gives it. */
export type CardRow = {
  id: string
  board_id: string
  column_id: string
  key: string
  title: string
  revision: number
  is_done: boolean
  run_status:
    'queued' | 'waiting_deps' | 'running' | 'cancel_requested' | 'blocked' | 'unknown' | null
  assignee_agent_id: string | null
  assignee_name: string | null
  work_session_id: string | null
}
export type BoardDetail = {
  columns: { id: string; name: string; order: number; auto_start: boolean }[]
  cards: CardRow[]
}

export type Card = {
  id: string
  board: string
  column: string
  key: string
  title: string
  revision: number
  state: NonNullable<CardRow['run_status']> | 'done' | 'idle'
  bot?: Omit<BotRef, 'face'> & Partial<Pick<BotRef, 'face'>>
  /** The chat its work happens in. */
  chat?: string
}
export type Column = {
  id: string
  name: string
  /** Moving a card here starts its Bot. */
  autoStart: boolean
  cards: Card[]
}
export type MoveFailure = 'conflict' | 'gone' | 'denied' | 'failed'
/** `run` is what the server says the card does in its new column. */
export type Moved = { failure: MoveFailure } | { failure?: undefined; run: CardRow['run_status'] }

export function columnsOf(
  { columns, cards }: BoardDetail,
  conversations: readonly AgentConversation[],
): Column[] {
  const rows = byId(conversations)

  return [...columns]
    .sort((a, b) => a.order - b.order)
    .map(({ id, name, auto_start }) => ({
      id,
      name,
      autoStart: auto_start,
      // The server lists them in their order already.
      cards: cards
        .filter((card) => card.column_id === id)
        .map((card) => ({
          id: card.id,
          board: card.board_id,
          column: card.column_id,
          key: card.key,
          title: card.title,
          revision: card.revision,
          state: card.run_status ?? (card.is_done ? 'done' : 'idle'),
          // A teammate's Bot is not in this person's list, so it has a name and no face.
          bot: card.assignee_agent_id
            ? (botRef(rows, card.assignee_agent_id) ?? {
                id: card.assignee_agent_id,
                name: card.assignee_name ?? '',
              })
            : undefined,
          chat: card.work_session_id ?? undefined,
        })),
    }))
}

/** Where the work is: a column with a card that waits or runs, else the first with any card. */
export function firstColumn(columns: readonly Column[]): number {
  const busy = columns.findIndex(({ cards }) =>
    cards.some(({ state }) => state === 'blocked' || state === 'running'),
  )

  return Math.max(0, busy === -1 ? columns.findIndex(({ cards }) => cards.length > 0) : busy)
}

const FAILURES: Record<string, MoveFailure> = {
  board_card_changed: 'conflict',
  board_card_running: 'conflict',
  board_card_not_found: 'gone',
  board_column_not_found: 'gone',
  board_not_found: 'gone',
  board_read_only: 'denied',
  board_owner_required: 'denied',
  forbidden: 'denied',
}

/** At once on screen; back in its column on any refusal. */
export async function moveCard(card: Card, column: string): Promise<Moved> {
  let run: CardRow['run_status'] = null
  const list = ({ id }: Server) => keys.board(id, card.board)
  const place = (server: Server, to: string) =>
    queryClient.setQueryData<BoardDetail>(list(server), (data) =>
      data
        ? {
            ...data,
            cards: data.cards.map((one) => (one.id === card.id ? { ...one, column_id: to } : one)),
          }
        : data,
    )
  const code = await write(list, async (api, teamId, server) => {
    // An undo holds the card as it was before the move; the Board on screen has it as it is now.
    const now = queryClient
      .getQueryData<BoardDetail>(list(server))
      ?.cards.find(({ id }) => id === card.id)

    // A read on its way would put the card back.
    await queryClient.cancelQueries({ queryKey: list(server) })
    place(server, column)
    try {
      const moved = await api.send<CardRow>(
        'POST',
        `/agent/boards/${encodeURIComponent(card.board)}/cards/${encodeURIComponent(card.id)}/move?teamId=${encodeURIComponent(teamId)}`,
        { expected_revision: now?.revision ?? card.revision, column_id: column },
      )

      run = moved.run_status
    } catch (error) {
      place(server, now?.column_id ?? card.column)
      throw error
    }
  })

  return code === undefined ? { run } : { failure: FAILURES[code] ?? 'failed' }
}

const remembered = (server: string) => `board:${server}`

/** `boardId` opens that one; else the one last chosen on this server, else the default. */
export function useBoard(boardId?: string) {
  const server = useSession()?.server.id ?? ''
  const boards = useBoards()
  const [chosen, setChosen] = useState<string>()
  const wanted = chosen ?? boardId ?? Storage.getItemSync(remembered(server))
  const board = (
    boards.data?.find((one) => one.id === wanted) ??
    boards.data?.find((one) => one.is_default) ??
    boards.data?.[0]
  )?.id
  const detail = useTeamQuery({
    key: (id) => keys.board(id, board ?? ''),
    read: (api, teamId) =>
      api.get<BoardDetail>(`/agent/boards/${encodeURIComponent(board ?? '')}`, { teamId }),
    enabled: board !== undefined,
  })
  const conversations = useConversations().data
  const columns = useMemo(
    () => (detail.data ? columnsOf(detail.data, conversations ?? []) : []),
    [detail.data, conversations],
  )
  const choose = useCallback(
    (id: string) => {
      Storage.setItemSync(remembered(server), id)
      setChosen(id)
    },
    [server],
  )
  const { refetch: again } = detail
  const { refetch: relist } = boards
  // A read that waits for a Board cannot be asked for again.
  const refresh = useCallback(
    (): Promise<unknown> => Promise.all([relist(), board === undefined ? undefined : again()]),
    [relist, again, board],
  )

  return {
    boards: boards.data ?? [],
    board,
    columns,
    status: statusOf(board === undefined ? boards : detail),
    choose,
    refresh,
  }
}
