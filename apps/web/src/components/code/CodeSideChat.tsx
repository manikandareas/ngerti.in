import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'

import { CodeContext, useCodeHost, useWorkspaceBinding } from '../../app/workspace/code/CodeContext'
import { checkoutPath } from '../../app/workspace/code/codeTabs'
import { readTask, taskMode } from '../../app/workspace/code/workMode'
import { WorkspacePaneContext, useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { workspaceBindingKey } from '../../lib/projectWorkspace'
import { runtimeFilePathFromHref } from '../../lib/runtimeFileLink'
import { AgentPanel } from '../agent/AgentPanel'
import { ProjectForkDialog } from '../agent/summary/ProjectForkDialog'
import { useOpenQuestions } from '../agent/summary/useOpenQuestions'
import { useSessionInputRequests } from '../agent/summary/useSessionInputRequests'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { toast } from '../ui/toast'

import { ArrowLeft, ArrowUpRight, FileDiff, GitFork } from './icons'
import { SelectedMessage } from './SelectedMessage'

import type { AgentConversation } from '../../api'
import type { CodeResource, SideTarget } from '../../app/workspace/code/codeTabs'
import type { WorkspaceController } from '../../app/workspace/useWorkspaceController'
import type { WorkspaceBinding } from '../../lib/projectWorkspace'
import type { ReactNode } from 'react'

export function SideBoundary({
  teamId,
  sessionId,
  expected,
  children,
}: {
  teamId: string
  sessionId: string
  expected?: string
  children: (row: AgentConversation, binding: WorkspaceBinding) => ReactNode
}) {
  const detail = useQuery({
    queryKey: ['code-side-target', teamId, sessionId],
    queryFn: () => readTask(teamId, sessionId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const task = detail.data
  const binding = useWorkspaceBinding(task?.workspace)

  if (detail.isPending)
    return (
      <p role="status" className="p-3 text-xs">
        {t('Opening task…')}
      </p>
    )
  if (!detail.isFetchedAfterMount && !detail.isError) return null
  if (
    detail.isError ||
    !task ||
    task.archivedAt ||
    task.sessionId !== sessionId ||
    task.teamId !== teamId ||
    taskMode(task) !== 'code' ||
    !task.workspace?.computer ||
    !binding ||
    (expected &&
      (!task.isOwner ||
        task.readOnly ||
        workspaceBindingKey(binding) !== expected))
  )
    return (
      <div className="p-3 text-xs" role="alert">
        {t('The task or checkout is unavailable. Check access before reopening it.')}
        <Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )

  return <>{children(task, binding)}</>
}

type Props = {
  teamId: string
  sessionId: string
  ws: WorkspaceController
  userName: string
  hide: () => void
  share: (text: string) => void
  open: (
    resource: CodeResource,
    preview?: boolean,
    location?: { line?: number; column?: number },
  ) => void
  close: () => void
}
export function CodeSideChat(props: Props) {
  return (
    <SideBoundary teamId={props.teamId} sessionId={props.sessionId}>
      {(row, binding) => <SideConversation {...props} task={row} binding={binding} />}
    </SideBoundary>
  )
}

function SideConversation({
  teamId,
  sessionId,
  task,
  binding,
  ws,
  userName,
  open,
  share,
  hide,
  close,
}: Props & { task: AgentConversation; binding: WorkspaceBinding }) {
  const pane = useWorkspacePane()
  const context = useMemo(
    () =>
      pane ? { ...pane, paneId: `${pane.paneId}:side:${sessionId}`, cornerPane: false } : null,
    [pane, sessionId],
  )
  const host = useCodeHost()!
  const projects = useProjectRegistry(teamId)
  const project = projects.data?.find((row) => row.id === task.workspace?.projectId)
  const [fork, setFork] = useState(false)
  const [title, setTitle] = useState(task.title)
  const root = useRef<HTMLDivElement>(null)
  const inputQueue = useSessionInputRequests(sessionId, teamId)
  const openQuestions = useOpenQuestions(sessionId, inputQueue)
  const target: SideTarget = { sessionId, binding: workspaceBindingKey(binding) }
  const owned = Boolean(task.isOwner) && !task.readOnly
  const file = useStableCallback((path: string, line?: number, column?: number, keep = false) => {
    if (!owned || !checkoutPath(path)) {
      toast.error(t('This file is unavailable in the selected task.'))

      return
    }
    open({ kind: 'file', path, target }, !keep, { line, column })
  })
  const diff = useStableCallback((runId?: string) =>
    open({ kind: 'diff', target, selection: runId ? { mode: 'run', runId } : { mode: 'working' } }),
  )
  const openLink = useStableCallback((href: string) => {
    const resolved = runtimeFilePathFromHref(href)

    if (!resolved) return false
    const path = resolved.startsWith(`${binding.path}/`)
      ? resolved.slice(binding.path.length + 1)
      : !href.startsWith('/') && resolved.startsWith('/workspace/')
        ? resolved.slice('/workspace/'.length)
        : undefined
    const match = /(?::|#L)(\d+)(?::(\d+))?$/.exec(href)

    file(
      path ?? '',
      match ? Number(match[1]) : undefined,
      match?.[2] ? Number(match[2]) : undefined,
    )

    return true
  })
  const stableHide = useStableCallback(hide)
  const sideContextValue = useMemo(
    () => ({
      activity: host.activity,
      project,
      advance: stableHide,
      openFile: file,
      openDiff: diff,
      openLink,
      launch: host.launch,
      chooseDraft: host.chooseDraft,
    }),
    [host.activity, project, stableHide, file, diff, openLink, host.launch, host.chooseDraft],
  )
  const promote = (id: string) => ws.workspaceActions.selectSession(id, { teamId })

  return (
    <WorkspacePaneContext value={context}>
      <CodeContext.Provider value={sideContextValue}>
        <div ref={root} data-code-side className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="code-panel-toolbar text-xs text-secondary">
            <IconButton size="sm" icon={<ArrowLeft />} onClick={hide} label={t('Back to parent')} />
            <div className="min-w-0 flex-1 px-1">
              <h3 className="truncate font-medium text-main" title={title}>
                {title}
              </h3>
              <p className="truncate text-[11px] text-tertiary" title={binding.path}>
                {task.runtimeLabel ?? project?.name ?? t('Checkout')} · {binding.path}
              </p>
            </div>
            {owned && (
              <>
                <IconButton
                  size="sm"
                  icon={<FileDiff />}
                  onClick={() => diff()}
                  label={t('Changes')}
                />
                <IconButton
                  size="sm"
                  icon={<GitFork />}
                  onClick={() => setFork(true)}
                  label={t('Fork')}
                />
              </>
            )}
            <IconButton
              size="sm"
              icon={<ArrowUpRight />}
              onClick={() => promote(sessionId)}
              label={t('Open as main')}
            />
          </header>
          <SelectedMessage root={root} quote={(value) => share(`${title}\n${value}`)} />
          <div className="flex min-h-0 min-w-0 flex-1">
            <AgentPanel
              variant="page"
              open
              userName={userName}
              teamId={teamId}
              sessionId={sessionId}
              sessionReadOnly={task.readOnly}
              isTeamAdmin={ws.currentTeam?.role === 'ADMINISTRATOR'}
              openQuestions={openQuestions}
              focusComposerOnOpen
              onOpenAgentSettings={() => ws.openSettingsSection('workspace.agent')}
              onOpenNgertiinLink={ws.stableOpenNgertiinLinkFromChat}
              onSessionChange={(id) => {
                if (!id) close()
                else if (id !== sessionId) promote(id)
              }}
              onTitleChange={(next, id) => {
                if (id === sessionId) setTitle(next)
              }}
            />
          </div>
          {fork && task.workspace?.projectId && (
            <ProjectForkDialog
              teamId={teamId}
              sessionId={sessionId}
              projectId={task.workspace.projectId}
              path={binding.path}
              kind="fork"
              onClose={() => setFork(false)}
              onOpen={(id) => open({ kind: 'side', sessionId: id })}
            />
          )}
        </div>
      </CodeContext.Provider>
    </WorkspacePaneContext>
  )
}
