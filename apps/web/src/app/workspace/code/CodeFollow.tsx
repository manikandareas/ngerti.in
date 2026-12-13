import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { agentSessionsQuery } from '../../../components/sidebar/agentSessions'
import { usePushed } from '../../../components/channels/agentChanges'
import {
  workspaceBindingQueryKey,
  workspaceDiff,
  workspaceRuns,
} from '../../../lib/projectWorkspace'
import { workspaceLinks } from '../../../lib/projectGithub'
import { readAccountStorage, writeAccountStorage } from '../../accountStorage'
import { useCodePreferences } from './codePreferences'
import type { AgentConversation } from '../../../api'
import type { WorkspaceBinding } from '../../../lib/projectWorkspace'
import type { CodeResource } from './codeTabs'

// Mount only while the active pane has room and no open tool. Reopening a tab,
// changing focus, or reconnecting establishes a new boundary for live events.
export function CodeFollow({
  teamId,
  task,
  binding,
  repository,
  storageKey,
  show,
}: {
  teamId: string
  task: AgentConversation
  binding: WorkspaceBinding
  repository?: string
  storageKey: string
  show: (resource: CodeResource) => void
}) {
  const { autoDiff, autoPull, autoChild } = useCodePreferences()
  const { sessionId } = task
  const client = useQueryClient()
  const connected = usePushed(teamId)
  const since = useRef(0)
  const open = useRef(show)

  useLayoutEffect(() => {
    open.current = show
  })
  useLayoutEffect(() => {
    const reset = () => {
      since.current = Date.now()
    }

    reset()
    window.addEventListener('focus', reset)
    window.addEventListener('offline', reset)
    document.addEventListener('visibilitychange', reset)

    return () => {
      window.removeEventListener('focus', reset)
      window.removeEventListener('offline', reset)
      document.removeEventListener('visibilitychange', reset)
    }
  }, [connected, repository, autoDiff, autoPull, autoChild])
  const { data: child } = useQuery({
    ...agentSessionsQuery(teamId),
    enabled: false,
    select: (rows) =>
      autoChild === 'on'
        ? rows.find(
            (row) => row.parentSessionId === sessionId && !row.projectFork && !row.archivedAt,
          )
        : undefined,
  })
  const pr =
    autoPull === 'on'
      ? task.linkedResources
          ?.filter((row) => row.provider === 'github' && !row.kind && row.number)
          .sort((a, b) => Date.parse(b.linkedAt) - Date.parse(a.linkedAt))[0]
      : undefined
  const lastMessage = task.messageCount
  const live = task.activeRun?.streamId

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    const ready = (stamp: string) =>
      !cancelled &&
      Date.parse(stamp) > since.current &&
      document.hasFocus() &&
      !document.hidden &&
      !document.querySelector('[role=dialog],[role=alertdialog],[role=menu],[role=listbox]') &&
      !document.activeElement?.closest('.xterm,[data-code-terminal],[data-code-details]')
    const reveal = (id: string, stamp: string, resource: CodeResource) => {
      if (!ready(stamp)) return
      const key = storageKey + '.seen'
      let seen: string[] = []

      try {
        const raw = JSON.parse(readAccountStorage(key) ?? '[]')

        if (Array.isArray(raw)) seen = raw.filter((value) => typeof value === 'string')
      } catch {
        /* A malformed display preference should not block a new event. */
      }
      if (seen.includes(id)) return
      writeAccountStorage(key, JSON.stringify([id, ...seen].slice(0, 32)))
      open.current(resource)
    }
    const inspect = async () => {
      if (child && ready(child.createdAt)) {
        reveal('child:' + child.sessionId, child.createdAt, { kind: 'subagents' })

        return
      }
      if (pr?.number && ready(pr.linkedAt)) {
        const links = await workspaceLinks(teamId, sessionId, repository)

        if (links.resources.some((row) => row.id === pr.id)) {
          reveal('pr:' + pr.id, pr.linkedAt, {
            kind: 'pull',
            number: pr.number,
            resourceId: pr.id,
            repository,
          })

          return
        }
      }
      if (autoDiff !== 'on' || live || !ready(task.lastActiveAt)) return
      const base = workspaceBindingQueryKey(teamId, sessionId, binding)
      const runs = await client.fetchQuery({
        queryKey: [...base, 'runs'],
        queryFn: () => workspaceRuns(teamId, sessionId),
        retry: false,
      })
      const run = runs.find(
        (row) => row.workspaceId === binding.workspaceId && row.path === binding.path,
      )

      if (!run || !ready(run.createdAt) || run.endKind === 'recovered_observed') return
      if (['pending', 'awaiting_end', 'capturing'].includes(run.state)) {
        if (Date.now() - Date.parse(run.updatedAt) < 60_000)
          timer = window.setTimeout(() => void inspect().catch(() => {}), 2000)

        return
      }
      if (!['partial', 'ready'].includes(run.state)) return
      const available = run.repositories
        ?.filter((row) => row.state === 'ready')
        .map((row) => row.relativePath)
      const selection = {
        mode: 'run' as const,
        runId: run.id,
        repository: available?.find((path) => path === repository) ?? available?.[0],
      }
      const diff = await client.fetchQuery({
        queryKey: [...base, 'diff', selection],
        queryFn: () => workspaceDiff(teamId, sessionId, selection),
        retry: false,
      })

      if (diff.files.length) reveal('run:' + run.id, run.createdAt, { kind: 'diff', selection })
    }

    // Following is optional. The explicit tools own errors, retries and missing grants.
    void inspect().catch(() => {})

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    teamId,
    sessionId,
    task.lastActiveAt,
    child,
    pr,
    lastMessage,
    autoDiff,
    live,
    client,
    repository,
    storageKey,
    binding,
  ])

  return null
}
