import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { taskMode } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { ProjectForkDialog } from '../agent/summary/ProjectForkDialog'
import { useAgentSessions } from '../sidebar/agentSessions'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

import type { AgentConversation } from '../../api'

type Props = {
  teamId: string
  task: AgentConversation
  open: (sessionId: string) => void
  promote: (sessionId: string) => void
}
const status = (row: AgentConversation) =>
  row.inputRequests?.length || row.waitingAnswers?.length
    ? t('Needs input')
    : row.activeRun
      ? t('Working')
      : row.workspace?.state === 'preparing'
        ? t('Preparing')
        : row.workspace?.state === 'failed'
          ? t('Setup failed')
          : row.projectOrganization?.settledAt
            ? t('Settled')
            : t('Idle')
const parent = (row: AgentConversation) => row.projectFork?.sourceSessionId ?? row.parentSessionId

export function CodeChats({ teamId, task, open, promote, tree }: Props & { tree: boolean }) {
  const sessions = useAgentSessions(teamId, false)
  const [filter, setFilter] = useState('')
  const [newSide, setNewSide] = useState(false)
  const all = sessions.data ?? []
  const previous = all.find((row) => row.sessionId === parent(task))
  const children = new Map<string, AgentConversation[]>()

  for (const row of all) {
    const from = parent(row)

    if (from) children.set(from, [...(children.get(from) ?? []), row])
  }
  const rows: { row: AgentConversation; level: number }[] = []
  const seen = new Set([task.sessionId])
  const collect = (id: string, level: number) => {
    for (const row of children.get(id) ?? []) {
      if (seen.has(row.sessionId)) continue
      seen.add(row.sessionId)
      rows.push({ row, level })
      if (tree) collect(row.sessionId, level + 1)
    }
  }

  collect(task.sessionId, 0)
  if (!tree) {
    for (const row of all) {
      if (!seen.has(row.sessionId) && taskMode(row) === 'code') rows.push({ row, level: 0 })
    }
  }
  const filtered = rows.filter(
    ({ row }) =>
      (tree || taskMode(row) === 'code') &&
      [row.title, row.workspace?.path, row.runtimeLabel].some((value) =>
        value?.toLowerCase().includes(filter.trim().toLowerCase()),
      ),
  )

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="text-sm text-main">{tree ? t('Subagents') : t('Side chats')}</strong>
        {task.isOwner && task.workspace?.projectId && (
          <Button size="sm" onClick={() => setNewSide(true)}>
            {t('New side chat')}
          </Button>
        )}
      </div>
      {previous && (
        <Button
          variant="plain"
          type="button"
          className="truncate text-left hover:underline"
          onClick={() => promote(previous.sessionId)}
        >
          ← {previous.avatar ? t('Managing bot') : t('Parent')} · {previous.title}
        </Button>
      )}
      {tree ? (
        <NativeChildren teamId={teamId} task={task} />
      ) : (
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('Find another task')}
        />
      )}
      {sessions.isError ? (
        <p role="alert">{t('Could not load related tasks.')}</p>
      ) : (
        !filtered.length && (
          <p>
            {sessions.isPending
              ? t('Loading tasks…')
              : tree
                ? t('No delegated tasks or side chats.')
                : t('No matching tasks.')}
          </p>
        )
      )}
      {filtered.map(({ row, level }) => {
        const shared =
          row.workspace?.path &&
          row.workspace.path === task.workspace?.path &&
          row.workspace.computer?.deviceId === task.workspace.computer?.deviceId &&
          row.workspace.computer?.ownerId === task.workspace.computer?.ownerId
        const kind =
          row.projectFork?.kind === 'side-chat'
            ? t('Side chat')
            : row.projectFork
              ? t('Fork')
              : row.avatar
                ? t('Bot')
                : row.parentSessionId
                  ? t('Delegated task')
                  : t('Task')

        return (
          <div
            className="grid min-w-0 grid-cols-1 gap-1 border-t border-line-control py-2"
            style={{ marginLeft: Math.min(level, 5) * 12 }}
            key={row.sessionId}
          >
            <span className="text-tertiary">
              {kind} · {status(row)}
              {row.readOnly ? ` · ${t('Read only')}` : ''}
            </span>
            <Button
              variant="plain"
              className="break-words text-left text-sm font-medium text-main hover:underline"
              onClick={() =>
                taskMode(row) === 'code' ? open(row.sessionId) : promote(row.sessionId)
              }
            >
              {row.title || t('Untitled task')}
            </Button>
            {row.workspace && (
              <span className="truncate" title={row.workspace.path}>
                {row.runtimeLabel ?? t('Checkout')} ·{' '}
                {shared ? t('Shared checkout') : row.workspace.path}
              </span>
            )}
            {tree && row.lastMessage?.text && (
              <p className="line-clamp-3 break-words">{row.lastMessage.text}</p>
            )}
          </div>
        )
      })}
      {newSide && task.workspace?.projectId && (
        <ProjectForkDialog
          teamId={teamId}
          projectId={task.workspace.projectId}
          sessionId={task.sessionId}
          path={task.workspace.path}
          kind="side-chat"
          onClose={() => setNewSide(false)}
          onOpen={open}
        />
      )}
    </div>
  )
}

function NativeChildren({ task, teamId }: Pick<Props, 'task' | 'teamId'>) {
  const { data } = useQuery({
    queryKey: ['code-native-children', teamId, task.sessionId, task.messageCount],
    retry: false,
    gcTime: 0,
    queryFn: () =>
      api.agentGetConversation(task.sessionId, teamId, { tail: 24, runtimeState: 'omit' }),
    refetchInterval: task.activeRun ? 8_000 : false,
    select: (detail) => {
      const states = new Map<string, string>()

      for (const message of detail.messages) {
        if (message.role !== 'assistant' || message.excludedFromContext) continue
        for (const value of message.parts) {
          const part = value as { subagent?: boolean; toolCallId?: string; state?: string } | null

          if (!part?.subagent || !part.toolCallId) continue
          states.set(
            part.toolCallId,
            part.state === 'output-available'
              ? t('Completed')
              : part.state === 'output-error'
                ? t('Failed')
                : detail.activeRun
                  ? t('Working')
                  : t('No result'),
          )
        }
      }

      return Array.from(states.values())
    },
  })

  if (!data?.length) return null

  return (
    <section>
      <strong>
        {t('Recent provider activity')} · {t('Read only')}
      </strong>
      {data.map((state, i) => (
        <p key={i}>
          {t('Subagent')} {i + 1} · {state}
        </p>
      ))}
    </section>
  )
}
