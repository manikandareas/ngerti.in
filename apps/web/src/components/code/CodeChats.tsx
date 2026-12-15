import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { taskMode } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import { ProjectForkDialog } from '../agent/summary/ProjectForkDialog'
import { Empty } from '../secondary-sidebar/rows'
import { useAgentSessions } from '../sidebar/agentSessions'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'

import {
  ArrowLeft,
  ArrowUpRight,
  CircleDashed,
  MessageSquare,
  Plus,
  Search,
  X,
  ListTree,
} from './icons'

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
    <div className="flex min-h-0 min-w-0 flex-1 flex-col text-xs text-secondary">
      <div className="code-panel-toolbar">
        <Search size={15} className="ml-1 shrink-0 text-tertiary" />
        <Input
          className="code-search-field flex-1"
          data-code-search
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && filter) {
              event.stopPropagation()
              setFilter('')
            }
          }}
          aria-label={tree ? t('Find subagents') : t('Find another task')}
          placeholder={tree ? t('Find subagents') : t('Find another task')}
        />
        {filter && (
          <IconButton
            label={t('Clear search')}
            size="sm"
            icon={<X />}
            onClick={() => setFilter('')}
          />
        )}
        {task.isOwner && task.workspace?.projectId && (
          <IconButton
            size="sm"
            label={t('New side chat')}
            icon={<Plus />}
            onClick={() => setNewSide(true)}
          />
        )}
      </div>
      {previous && (
        <Button
          variant="plain"
          type="button"
          className="mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-tertiary hover:bg-state-hover hover:text-main"
          onClick={() => promote(previous.sessionId)}
        >
          <ArrowLeft size={14} className="shrink-0" />
          <span className="truncate">
            {previous.avatar ? t('Managing bot') : t('Parent')} · {previous.title}
          </span>
        </Button>
      )}
      {tree && <NativeChildren teamId={teamId} task={task} />}
      {sessions.isError ? (
        <Empty icon={<MessageSquare />} title={t('Could not load related tasks.')}>
          <Button size="sm" variant="secondary" onClick={() => void sessions.refetch()}>
            {t('Retry')}
          </Button>
        </Empty>
      ) : !filtered.length ? (
        <Empty
          icon={tree ? <ListTree /> : <MessageSquare />}
          title={
            sessions.isPending
              ? t('Loading tasks…')
              : filter
                ? t('No matching tasks')
                : tree
                  ? t('No delegated tasks or side chats')
                  : t('No other tasks')
          }
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2 scrollbar-thin">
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

            const running = Boolean(row.activeRun || row.workspace?.state === 'preparing')
            const info = [
              kind,
              row.runtimeLabel,
              shared ? t('Shared checkout') : row.workspace?.path,
              row.readOnly && t('Read only'),
            ]
              .filter(Boolean)
              .join(' · ')

            return (
              <div
                className="group flex min-w-0 items-center rounded-lg px-1 hover:bg-state-hover focus-within:bg-state-hover"
                style={{ marginLeft: Math.min(level, 5) * 12 }}
                key={row.sessionId}
              >
                <Button
                  variant="plain"
                  className="flex min-w-0 flex-1 items-start gap-2 rounded-md px-1.5 py-2 text-left"
                  title={info}
                  onClick={() =>
                    taskMode(row) === 'code' ? open(row.sessionId) : promote(row.sessionId)
                  }
                >
                  <MessageSquare size={15} className="mt-0.5 shrink-0 text-tertiary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-main">
                      {row.title || t('Untitled task')}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-tertiary">{info}</span>
                    {tree && row.lastMessage?.text && (
                      <span className="mt-1 line-clamp-2 break-words">{row.lastMessage.text}</span>
                    )}
                  </span>
                  <Badge
                    variant={
                      running
                        ? 'attention'
                        : row.workspace?.state === 'failed'
                          ? 'destructive'
                          : 'subtle'
                    }
                  >
                    {running && <CircleDashed size={13} className="motion-safe:animate-spin" />}
                    {status(row)}
                  </Badge>
                </Button>
                {taskMode(row) === 'code' && (
                  <IconButton
                    size="sm"
                    label={t('Open as main')}
                    className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                    icon={<ArrowUpRight />}
                    onClick={() => promote(row.sessionId)}
                  />
                )}
              </div>
            )
          })}
        </div>
      )}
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
    <section className="mx-3 max-h-36 shrink-0 overflow-auto border-b border-line-control/60 py-2 text-tertiary">
      <strong className="font-medium text-secondary">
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
