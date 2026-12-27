// The Code tab: a person's Tasks, grouped by what they can do about them from a phone.
import { useIsFocused } from 'expo-router'
import { useMemo } from 'react'

import { useConversations, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'
import { useNow } from '../../kit/use-now'
import { botOf, byId, faceOf, isBot, isInterrupted, isRunning } from '../chat/bots'

import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { FaceOf } from '../../kit/face'
import type { UseQueryResult } from '@tanstack/react-query'

export type Task = {
  id: string
  title: string
  /** The project's name, or its folder while the names are not read yet. */
  project?: string
  /** The listing does not carry the branch; `useReview` does. */
  branch?: string
  bot?: { name: string; face: FaceOf }
  state: 'working' | 'asks' | 'ready' | 'failed' | 'idle'
  at: number
  conversation: AgentConversation
}
export type Tasks = { ready: Task[]; running: Task[]; open: Task[]; snoozed: Task[]; done: Task[] }

const CALM_MS = 30_000

const asks = ({ inputRequests, runtimeState }: AgentConversation): boolean =>
  Boolean(runtimeState?.requests?.length) ||
  (inputRequests ?? []).some(({ status }) => status === 'open')

const unread = ({ activitySeq, readSeq }: AgentConversation): boolean =>
  (activitySeq ?? 0) > (readSeq ?? 0)

export function stateOf(row: AgentConversation): Task['state'] {
  if (asks(row)) return 'asks'
  if (isRunning(row)) return 'working'
  if (isInterrupted(row)) return 'failed'

  return unread(row) ? 'ready' : 'idle'
}

export function groupOf(row: AgentConversation, now: number): keyof Tasks {
  const { settledAt, snoozedUntil } = row.projectOrganization ?? {}

  // Settled: the person closed it, whatever happened since.
  if (settledAt) return 'done'
  // Snoozed: put off until a time that has not come. After it, the Task is judged again.
  if (snoozedUntil && Date.parse(snoozedUntil) > now) return 'snoozed'
  // A live run waiting for input belongs above the collapsed shelves too.
  if (asks(row) || (!isRunning(row) && unread(row))) return 'ready'

  return isRunning(row) ? 'running' : 'open'
}

export function groupTasks(
  conversations: readonly AgentConversation[],
  now: number,
  projects?: ReadonlyMap<string, string>,
): Tasks {
  const rows = byId(conversations)
  const tasks: Tasks = { ready: [], running: [], open: [], snoozed: [], done: [] }

  for (const row of conversations) {
    const { workspace } = row

    // A Code Task is someone's own conversation in a project, not a Bot or a group.
    if (!workspace?.projectId || row.archivedAt || row.isOwner === false) continue
    if (row.kind === 'channel' || isBot(row)) continue

    const bot = rows.get(row.projectBot?.sessionId ?? '') ?? botOf(row, rows)

    tasks[groupOf(row, now)].push({
      id: row.sessionId,
      title: row.title,
      project:
        projects?.get(workspace.projectId) ?? workspace.path.split('/').filter(Boolean).at(-1),
      bot: bot && { name: bot.title, face: faceOf(bot) },
      state: stateOf(row),
      at: Date.parse(row.lastActiveAt),
      conversation: row,
    })
  }
  const pinned = ({ conversation }: Task) => Number(!!conversation.projectOrganization?.pinned)

  for (const list of Object.values<Task[]>(tasks))
    list.sort((a, b) => pinned(b) - pinned(a) || b.at - a.at)

  return tasks
}

export type Project = {
  id: string
  name: string
  computer: { deviceId: string; ownerId: string }
  rootPath: string
  settings: {
    defaultRuntimeId?: string
    defaultModel?: string
    workspaceMode?: 'root' | 'worktree'
  }
  revision: number
  archivedAt?: string | null
  unregisteredAt?: string | null
}

export const useProjects = (): UseQueryResult<Project[]> =>
  useTeamQuery({
    key: keys.projects,
    enabled: useIsFocused(),
    read: (api, teamId) => api.get('/agent/projects', { teamId }),
  })

/** `undefined` until the conversations are read. */
export function useCodeTasks(): Tasks | undefined {
  const focused = useIsFocused()
  const conversations = useConversations({ enabled: focused }).data
  const projects = useProjects().data
  const now = useNow(CALM_MS, focused)

  return useMemo(
    () =>
      conversations &&
      groupTasks(conversations, now, new Map(projects?.map(({ id, name }) => [id, name]))),
    [conversations, projects, now],
  )
}

/** The checkout a person is looking at. The server refuses to act on any other. */
export function expectedWorkspace({ workspace }: AgentConversation) {
  if (!workspace?.computer) return undefined
  const { path, computer, workspaceId } = workspace

  return {
    path,
    computer: { ownerId: computer.ownerId, deviceId: computer.deviceId },
    workspaceId,
  }
}

export type Change =
  /** `lastActiveAt` makes the server refuse a snooze that would hide newer activity. */
  | { snoozedUntil: number | null; lastActiveAt?: string }
  | { settled: boolean }
  | { pinned: boolean }

/** Snooze until, settle, reopen or pin. Rejects with the server's `ApiError`. */
export async function organize(sessionId: string, change: Change): Promise<void> {
  const server = servers.active()

  if (!server) throw new Error('There is no server to write to.')
  const body =
    'snoozedUntil' in change
      ? {
          snoozedUntil:
            change.snoozedUntil === null ? null : new Date(change.snoozedUntil).toISOString(),
          lastActiveAt: change.lastActiveAt,
        }
      : change

  try {
    await apiFor(server).send(
      'PATCH',
      `/agent/conversations/${encodeURIComponent(sessionId)}/project-organization?teamId=${encodeURIComponent(server.teamId)}`,
      body,
    )
  } finally {
    // Also after a refusal: it means the list on screen is old.
    await queryClient.invalidateQueries({
      queryKey: keys.conversations(server.id, server.teamId),
    })
  }
}
