import { SelectedMessage } from './SelectedMessage'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { CodeContext, useCodeHost } from '../../app/workspace/code/CodeContext'
import { readTask, taskMode } from '../../app/workspace/code/workMode'
import { checkoutPath } from '../../app/workspace/code/codeTabs'
import { WorkspacePaneContext, useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { workspaceBindingKey } from '../../lib/projectWorkspace'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { runtimeFilePathFromHref } from '../../lib/runtimeFileLink'
import { AgentPanel } from '../agent/AgentPanel'
import { ProjectForkDialog } from '../agent/summary/ProjectForkDialog'
import { useOpenQuestions } from '../agent/summary/useOpenQuestions'
import { useSessionInputRequests } from '../agent/summary/useSessionInputRequests'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'
import type { AgentConversation } from '../../api'
import type { WorkspaceController } from '../../app/workspace/useWorkspaceController'
import type { CodeResource, SideTarget } from '../../app/workspace/code/codeTabs'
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
    (expected &&
      (!task.isOwner ||
        task.readOnly ||
        workspaceBindingKey({ ...task.workspace, computer: task.workspace.computer }) !== expected))
  )
    return (
      <div className="p-3 text-xs" role="alert">
        {t('The task or checkout is unavailable. Check access before reopening it.')}
        <Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )

  return (
    <>
      {children(task, {
        path: task.workspace.path,
        workspaceId: task.workspace.workspaceId,
        computer: task.workspace.computer,
      })}
    </>
  )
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
      pane ? { ...pane, paneId: pane.paneId + ':side:' + sessionId, cornerPane: false } : null,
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
  const owned = !!task.isOwner && !task.readOnly
  const file = (path: string, line?: number, column?: number, keep = false) => {
    if (!owned || !checkoutPath(path)) {
      toast.error(t('This file is unavailable in the selected task.'))

      return
    }
    open({ kind: 'file', path, target }, !keep, { line, column })
  }
  const diff = (runId?: string) =>
    open({ kind: 'diff', target, selection: runId ? { mode: 'run', runId } : { mode: 'working' } })
  const openLink = (href: string) => {
    const resolved = runtimeFilePathFromHref(href)

    if (!resolved) return false
    const path = resolved.startsWith(binding.path + '/')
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
  }
  const promote = (id: string) => ws.workspaceActions.selectSession(id, { teamId })

  return (
    <WorkspacePaneContext value={context}>
      <CodeContext.Provider
        value={{
          activity: host.activity,
          project,
          advance: hide,
          openFile: file,
          openDiff: diff,
          openLink,
          launch: host.launch,
          chooseDraft: host.chooseDraft,
        }}
      >
        <div ref={root} data-code-side className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="grid min-w-0 shrink-0 grid-cols-1 gap-1 border-b border-line-control px-3 py-2 text-xs">
            <b className="truncate text-main" title={title}>
              {title}
            </b>
            <span className="truncate" title={binding.path}>
              {task.runtimeLabel ?? project?.name ?? t('Checkout')} · {binding.path}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="ghost" size="sm" onClick={hide}>
                {t('Back to parent')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => promote(sessionId)}>
                {t('Open as main')}
              </Button>
              {owned && (
                <>
                  <Button variant="ghost" size="sm" onClick={() => diff()}>
                    {t('Changes')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setFork(true)}>
                    {t('Fork')}
                  </Button>
                </>
              )}
            </div>
          </header>
          <SelectedMessage root={root} quote={(value) => share(title + '\n' + value)} />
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
