import { useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderGit2, GitBranch, FileDiff, GitPullRequest, Play, Terminal } from 'lucide-react'
import { lazy, Suspense, useMemo, useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import {
  reconcileWorkspaceOperation,
  workspacePendingOperation,
  workspaceBindingQueryKey,
  promoteWorkspaceScratch,
  workspaceRepositories,
  workspaceRetention,
} from '../../../lib/projectWorkspace'
import { queryKeys } from '../../../lib/query/keys'
import { applyChange } from '../../channels/agentChanges'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'
import { Row, Chevron } from '../../secondary-sidebar/rows'
import { SummarySection } from './ChatSummaryRows'
import { WorkspaceFiles } from './WorkspaceFiles'
import { WorkspaceGitPanel } from './WorkspaceGit'
import { WorkspaceChanges } from './WorkspaceChanges'
import { WorkspaceActions } from './WorkspaceActions'
import { WorkspaceRetention } from './WorkspaceRetention'
import { WorkspacePullRequests } from './WorkspacePullRequests'
import { ProjectForkDialog } from './ProjectForkDialog'
import type { AgentConversation } from '../../../api/agent-types'
const ProjectTerminalDialog = lazy(() =>
  import('./ProjectTerminalDialog').then((module) => ({ default: module.ProjectTerminalDialog })),
)

import type { DiffSelection, WorkspaceBinding } from '../../../lib/projectWorkspace'

export function ProjectWorkspaceSection({
  teamId,
  sessionId,
  path,
  projectId,
  workspaceId,
  computer,
  scratch,
  onReference,
  projectFork,
  parentSessionId,
  canFork,
  onOpenSession,
  onOpenSideSession,
  onOpenLink,
  detailsOnly,
}: {
  teamId: string
  sessionId: string
  path: string
  projectId?: string
  workspaceId?: string
  computer: WorkspaceBinding['computer']
  scratch?: boolean
  onReference?: (path: string) => void
  projectFork?: AgentConversation['projectFork']
  parentSessionId?: string
  canFork?: boolean
  onOpenSession: (sessionId: string) => void
  onOpenSideSession?: (sessionId: string) => void
  onOpenLink: (url: string) => void
  detailsOnly?: { retained: boolean }
}) {
  const [fork, setFork] = useState<'fork' | 'side-chat' | null>(null)
  const [tab, setTab] = useState<'files' | 'git' | 'changes' | 'actions' | 'pulls' | null>(null)
  const [selection, setSelection] = useState<DiffSelection>()
  const [checking, setChecking] = useState(false)
  const [promoting, setPromoting] = useState(false)
  const [promoteName, setPromoteName] = useState<string | null>(null)
  const [terminal, setTerminal] = useState<{ actionId?: string; repository?: string } | null>(null)
  const [selectedRepository, setSelectedRepository] = useState<string | undefined>()
  const [actionRepository, setActionRepository] = useState<string | undefined>()
  const client = useQueryClient()
  const binding = useMemo(
    () => ({
      path,
      workspaceId,
      computer: { ownerId: computer.ownerId, deviceId: computer.deviceId },
    }),
    [path, workspaceId, computer.ownerId, computer.deviceId],
  )
  const base = workspaceBindingQueryKey(teamId, sessionId, binding)
  const retention = useQuery({
    queryKey: [...base, 'retention'],
    queryFn: () => workspaceRetention(teamId, sessionId),
    enabled: !detailsOnly && Boolean(projectId),
    refetchInterval: 4000,
    retry: false,
  })
  const retained =
    detailsOnly?.retained ?? Boolean(retention.data && retention.data.state !== 'ready')
  const activeTab = detailsOnly ? null : retained ? 'changes' : tab

  const layout = useQuery({
    queryKey: [...base, 'repositories'],
    queryFn: () => workspaceRepositories(teamId, sessionId),
    enabled: !detailsOnly,
    retry: false,
    staleTime: 5_000,
  })
  const repositories = layout.data?.repositories ?? []
  const currentRepository =
    repositories.find((row) => row.relativePath === selectedRepository)?.relativePath ??
    repositories[0]?.relativePath
  const terminalRepository =
    !tab || tab === 'files' ? undefined : tab === 'actions' ? actionRepository : currentRepository
  const pending = useQuery({
    queryKey: [...base, 'operation'],
    queryFn: () => workspacePendingOperation(teamId, sessionId),
    refetchInterval: 4_000,
    retry: false,
  })
  const promote = async () => {
    setPromoting(true)
    try {
      await promoteWorkspaceScratch(teamId, sessionId, promoteName?.trim() || undefined)
      await client.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
      await client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
      applyChange(client, { teamId, sessionId })
      toast.success(t('Project created from scratch folder'))
      setPromoteName(null)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setPromoting(false)
    }
  }
  const reconcile = async (operationId: string) => {
    setChecking(true)
    try {
      const result = await reconcileWorkspaceOperation(teamId, operationId)

      if (result.status === 'succeeded') toast.success(t('Operation confirmed'))
      else if (result.status === 'failed')
        toast.error(t('The operation failed. Check the workspace before trying again.'))
      else toast.info(t('The computer has not confirmed the operation yet.'))
      void client.invalidateQueries({ queryKey: base })
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setChecking(false)
    }
  }

  return (
    <SummarySection
      title={t('Workspace')}
      header={
        <div className="mt-1 grid grid-cols-1 min-w-0 gap-2">
          {!detailsOnly && (
            <p className="truncate text-xs text-tertiary" title={path}>
              {path}
            </p>
          )}
          {parentSessionId && !projectFork && (
            <button
              className="text-xs text-secondary underline text-left"
              onClick={() => onOpenSession(parentSessionId)}
            >
              {t('Open parent conversation')}
            </button>
          )}
          {projectFork && (
            <div className="text-xs text-secondary">
              <p>
                {projectFork.kind === 'side-chat' ? t('Portable side chat') : t('Portable fork')}
                {projectFork.omittedHistory ? ' · ' + t('Recent history only') : ''}
              </p>
              <button
                className="underline"
                onClick={() => onOpenSession(projectFork.sourceSessionId)}
              >
                {t('Open source task')}
              </button>
            </div>
          )}
          {projectId && canFork && !retained && (
            <div className="flex gap-1 flex-wrap">
              <Button size="sm" variant="secondary" onClick={() => setFork('fork')}>
                {t('Fork task')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setFork('side-chat')}>
                {t('Side chat')}
              </Button>
            </div>
          )}
          {scratch &&
            !projectId &&
            (promoteName === null ? (
              <Button size="sm" onClick={() => setPromoteName('')}>
                {t('Promote to project')}
              </Button>
            ) : (
              <form
                className="grid gap-1"
                onSubmit={(event) => {
                  event.preventDefault()
                  void promote()
                }}
              >
                <input
                  aria-label={t('Project name')}
                  className="rounded border border-line-control bg-surface p-2 text-xs"
                  value={promoteName}
                  onChange={(event) => setPromoteName(event.target.value)}
                  placeholder={t('Project name')}
                  maxLength={200}
                />
                <Button size="sm" type="submit" disabled={promoting}>
                  {t('Create project from folder')}
                </Button>
              </form>
            ))}
          {!detailsOnly && retention.data && (
            <WorkspaceRetention teamId={teamId} sessionId={sessionId} retention={retention.data} />
          )}
          {!detailsOnly && (
            <ul aria-label={t('Workspace tools')} className="-mx-2.5">
              {(
                [
                  {
                    id: 'files',
                    title: path.split('/').filter(Boolean).at(-1) ?? t('Workspace'),
                    note: path,
                    icon: <FolderGit2 />,
                  },
                  {
                    id: 'git',
                    title: t('Git'),
                    note: t('Branches and history'),
                    icon: <GitBranch />,
                  },
                  {
                    id: 'changes',
                    title: t('Changes'),
                    note: t('Review, stage and commit'),
                    icon: <FileDiff />,
                  },
                  {
                    id: 'pulls',
                    title: t('Pull requests'),
                    note: t('Open or update one from this branch'),
                    icon: <GitPullRequest />,
                  },
                  ...(projectId
                    ? [
                        {
                          id: 'actions' as const,
                          title: t('Actions'),
                          note: t('The project’s own commands'),
                          icon: <Play />,
                        },
                      ]
                    : []),
                ] as const
              )
                .filter((item) => !retained || item.id === 'changes')
                .map((item) => (
                  <Row
                    key={item.id}
                    icon={item.icon}
                    title={item.title}
                    note={item.note}
                    expanded={activeTab === item.id}
                    onClick={() => {
                      setSelection(undefined)
                      setTab(activeTab === item.id ? null : item.id)
                    }}
                    end={<Chevron open={activeTab === item.id} />}
                  />
                ))}
              {!retained && (
                <Row
                  icon={<Terminal />}
                  title={t('Terminal')}
                  note={t('Workspace terminal')}
                  onClick={() => setTerminal({ repository: terminalRepository })}
                  end={<Chevron open={false} />}
                />
              )}
            </ul>
          )}
          {activeTab && repositories.length > 0 && (
            <div className="grid gap-1 text-xs text-secondary">
              {activeTab === 'files' ? (
                <p>
                  {layout.data?.shared
                    ? t('Shared project folder; only configured repositories are checkpointed.')
                    : t('Isolated repository layout; other project folders are excluded.')}
                </p>
              ) : (
                <label className="grid gap-1">
                  {t('Repository')}
                  <select
                    aria-label={t('Workspace repository')}
                    className="rounded-md border border-line-control bg-surface px-2 py-1 text-xs"
                    value={tab === 'actions' ? (actionRepository ?? '') : (currentRepository ?? '')}
                    onChange={(event) => {
                      if (tab === 'actions') setActionRepository(event.target.value || undefined)
                      else {
                        setSelectedRepository(event.target.value)
                        setSelection(undefined)
                      }
                    }}
                  >
                    {tab === 'actions' && <option value="">{t('Workspace root')}</option>}
                    {repositories.map((row) => (
                      <option key={row.relativePath} value={row.relativePath}>
                        {row.relativePath}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
      }
    >
      {fork && projectId && !retained && (
        <ProjectForkDialog
          teamId={teamId}
          sessionId={sessionId}
          projectId={projectId}
          path={path}
          kind={fork}
          onClose={() => setFork(null)}
          onOpen={fork === 'side-chat' ? (onOpenSideSession ?? onOpenSession) : onOpenSession}
        />
      )}
      {pending.data && !retained && (
        <div className="mb-2 rounded border border-line-control p-2 text-xs text-secondary">
          <p>
            {pending.data.state === 'unknown'
              ? t('A workspace operation is unconfirmed.')
              : t('A workspace operation is in progress.')}
          </p>
          <Button
            size="sm"
            className="mt-1 w-full"
            disabled={checking}
            onClick={() => void reconcile(pending.data!.operationId)}
          >
            {t('Check operation receipt')}
          </Button>
        </div>
      )}
      {terminal && !retained && (
        <Suspense fallback={<p className="text-xs text-secondary">{t('Opening terminal…')}</p>}>
          <ProjectTerminalDialog
            binding={binding}
            teamId={teamId}
            sessionId={sessionId}
            path={
              repositories.find((row) => row.relativePath === terminal.repository)?.path ?? path
            }
            actionId={terminal.actionId}
            repository={terminal.repository}
            onClose={() => setTerminal(null)}
          />
        </Suspense>
      )}
      {activeTab === 'actions' && projectId && (
        <WorkspaceActions
          binding={binding}
          teamId={teamId}
          sessionId={sessionId}
          key={actionRepository ?? 'root'}
          projectId={projectId}
          repository={actionRepository}
          onTerminal={(actionId) => setTerminal({ actionId, repository: actionRepository })}
        />
      )}
      {activeTab === 'files' && (
        <WorkspaceFiles
          teamId={teamId}
          sessionId={sessionId}
          binding={binding}
          onReference={onReference}
        />
      )}
      {activeTab === 'pulls' && (
        <WorkspacePullRequests
          binding={binding}
          key={currentRepository ?? 'root'}
          teamId={teamId}
          sessionId={sessionId}
          repository={currentRepository}
          onOpenLink={onOpenLink}
        />
      )}
      {activeTab === 'git' && (
        <WorkspaceGitPanel
          binding={binding}
          key={currentRepository ?? 'root'}
          repository={currentRepository}
          teamId={teamId}
          sessionId={sessionId}
          onReviewCommit={(commit) => {
            setSelection({ mode: 'commit', commit })
            setTab('changes')
          }}
        />
      )}
      {activeTab === 'changes' && (
        <WorkspaceChanges
          binding={binding}
          key={`${selection?.commit ?? 'changes'}:${String(retained)}`}
          repository={currentRepository}
          teamId={teamId}
          sessionId={sessionId}
          initial={selection}
          retained={retained}
          workspaceId={workspaceId}
          workspacePath={path}
        />
      )}
    </SummarySection>
  )
}
