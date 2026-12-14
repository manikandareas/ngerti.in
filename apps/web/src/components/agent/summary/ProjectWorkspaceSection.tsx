import { lazy, Suspense } from 'react'
import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { SummarySection } from './ChatSummaryRows'
import { WorkspaceFiles } from './WorkspaceFiles'
import { WorkspaceGitPanel } from './WorkspaceGit'
import { WorkspaceChanges } from './WorkspaceChanges'
import { WorkspaceActions } from './WorkspaceActions'
import { WorkspacePullRequests } from './WorkspacePullRequests'
import { ProjectForkDialog } from './ProjectForkDialog'

import { useProjectWorkspace } from './useProjectWorkspace.ts'
import { ProjectWorkspaceHeader } from './ProjectWorkspaceHeader'

const ProjectTerminalDialog = lazy(() =>
  import('./ProjectTerminalDialog').then((module) => ({ default: module.ProjectTerminalDialog })),
)

export function ProjectWorkspaceSection(props: Parameters<typeof useProjectWorkspace>[0]) {
  const workspace = useProjectWorkspace(props)
  const {
    teamId,
    sessionId,
    path,
    projectId,
    workspaceId,
    onReference,
    onOpenSession,
    onOpenSideSession,
    onOpenLink,
    fork,
    setFork,
    setTab,
    selection,
    setSelection,
    checking,
    terminal,
    setTerminal,
    actionRepository,
    binding,
    retained,
    activeTab,
    repositories,
    currentRepository,
    pending,
    reconcile,
  } = workspace

  return (
    <SummarySection
      title={t('Workspace')}
      header={<ProjectWorkspaceHeader workspace={workspace} />}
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
