// One Board at a time: its columns with their cards, and moving a card.
import { useIsFocused } from 'expo-router'
import Storage from 'expo-sqlite/kv-store'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useBoards, useConversations, useSession, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { byId } from '../chat/bots'

import { statusOf, write } from './routines'
import { botRef } from './timeline'

import type { BotRef } from './timeline'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { Board } from '../../api/hooks'
import type { Server } from '../../api/servers'
import type { Role } from '../account/roles'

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
  members?: { id: string; role: Role }[]
}

export type Card = {
  scope?: Server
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
export type Moved =
  { failure: MoveFailure } | { failure?: undefined; run: CardRow['run_status']; revision: number }

export function columnsOf(
  { columns, cards }: BoardDetail,
  conversations: readonly AgentConversation[],
  scope?: Server,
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
          scope,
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

const boardKey = (id: string, teamId: string, board: string) =>
  [...keys.board(id, board), teamId] as const
const cardPath = ({ board, id }: Card) =>
  `/agent/boards/${encodeURIComponent(board)}/cards/${encodeURIComponent(id)}`

function mayMove(board?: Board, detail?: BoardDetail, viewer?: string) {
  if (!board || !viewer) return false
  if (board.visibility === 'private') return board.owner_id === viewer
  const role = detail?.members?.find(({ id }) => id === viewer)?.role

  return role === 'ADMINISTRATOR' || role === 'EDITOR'
}

/** The Board lists the work session ID even when this teammate cannot open it. */
export function useCardChat(card?: Card): string | undefined {
  const access = useTeamQuery({
    key: (id, teamId) => [...boardKey(id, teamId, card?.board ?? ''), 'chat', card?.id, card?.chat],
    enabled: Boolean(card?.chat),
    secret: true,
    read: async (api, teamId) => {
      if (!card?.chat) return null
      type Access = { card: { work_session_id: string | null; can_open_work_session?: boolean } }
      const { card: current } = await api.get<Access>(cardPath(card), { teamId })

      return current.can_open_work_session && current.work_session_id === card.chat
        ? card.chat
        : null
    },
  })

  return access.error ? undefined : (access.data ?? undefined)
}

/** A live refresh may beat the response. Only change the revision the person picked up. */
function patchCard(queryKey: ReturnType<typeof boardKey>, card: Card, patch: Partial<CardRow>) {
  queryClient.setQueryData<BoardDetail>(
    queryKey,
    (data) =>
      data && {
        ...data,
        cards: data.cards.map((one) =>
          one.id === card.id && one.revision === card.revision ? { ...one, ...patch } : one,
        ),
      },
  )
}

export async function moveCard(card: Card, column: string): Promise<Moved> {
  let result: Moved = { failure: 'failed' }
  const list = ({ id, teamId }: Server) => boardKey(id, teamId, card.board)
  const code = await write(
    list,
    async (api, teamId, server) => {
      const queryKey = list(server)

      await queryClient.cancelQueries({ queryKey, exact: true })
      patchCard(queryKey, card, { column_id: column })
      try {
        const moved = await api.send<CardRow>(
          'POST',
          `${cardPath(card)}/move?teamId=${encodeURIComponent(teamId)}`,
          { expected_revision: card.revision, column_id: column },
        )

        patchCard(queryKey, card, moved)
        result = { run: moved.run_status, revision: moved.revision }
      } catch (error) {
        patchCard(queryKey, card, { column_id: card.column })
        throw error
      }
    },
    card.scope,
  )

  return code === undefined ? result : { failure: FAILURES[code] ?? 'failed' }
}

const remembered = (server: string) => `board:${server}`
const BOARD_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

servers.onRemove((id) => Storage.removeItemSync(remembered(id)))

/** `boardId` opens that one; else the one last chosen on this server, else the default. */
function useSelection(server: string, boardId?: string) {
  const boards = useBoards()
  const [chosen, setChosen] = useState<{ server: string; id: string }>()
  const wanted =
    chosen?.server === server ? chosen.id : (boardId ?? Storage.getItemSync(remembered(server)))
  const available = useMemo(
    () => boards.data?.filter(({ id }) => BOARD_ID.test(id)) ?? [],
    [boards.data],
  )
  const selected =
    available.find((one) => one.id === wanted) ??
    available.find((one) => one.is_default) ??
    available.at(0)
  const { refetch: relist } = boards
  const outdated = !boards.isFetchedAfterMount && (boards.data?.length ?? 0) !== available.length

  // Discard cached IDs the server rejects before requesting the detail.
  useEffect(() => {
    if (outdated && server) void relist()
  }, [outdated, relist, server])
  const choose = useCallback(
    (id: string) => {
      Storage.setItemSync(remembered(server), id)
      setChosen({ server, id })
    },
    [server],
  )

  return {
    selected,
    available,
    choose,
    relist,
    fetching: boards.isFetching,
    status: outdated ? 'loading' : statusOf(boards),
  }
}

export function useBoard(boardId?: string) {
  const focused = useIsFocused()
  const scope = useSession()?.server
  const { selected, available, choose, relist, fetching, status } = useSelection(
    scope?.id ?? '',
    boardId,
  )
  const board = selected?.id
  const detail = useTeamQuery({
    key: (id, teamId) => boardKey(id, teamId, board ?? ''),
    read: (api, teamId) =>
      api.get<BoardDetail>(`/agent/boards/${encodeURIComponent(board ?? '')}`, { teamId }),
    enabled: focused && board !== undefined && !fetching && status === 'ready',
  })
  const conversations = useConversations({ enabled: focused }).data
  const columns = useMemo(
    () => (detail.data ? columnsOf(detail.data, conversations ?? [], scope) : []),
    [detail.data, conversations, scope],
  )
  const { refetch: again } = detail
  // A read that waits for a Board cannot be asked for again.
  const refresh = useCallback(
    (): Promise<unknown> => Promise.all([relist(), detail.isEnabled ? again() : undefined]),
    [relist, again, detail.isEnabled],
  )

  return {
    boards: available,
    board,
    canMove: mayMove(selected, detail.data, scope?.user.id),
    columns,
    status: status === 'ready' && board !== undefined ? statusOf(detail) : status,
    choose,
    refresh,
  }
}
