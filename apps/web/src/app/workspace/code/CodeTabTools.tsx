import { lazy, Suspense } from 'react'

import { t } from '../../../i18n'
import { newCodeDraft, draftSurface } from './workMode'
import type { CodeTab } from './codeTabs'
import type { CodePanelController } from './usePanelNavigation'

const CodeAttempts = lazy(() => import('../../../components/code/CodeAttempts').then((m) => ({ default: m.CodeAttempts })))
const CodeUsage = lazy(() => import('../../../components/code/CodeUsage').then((m) => ({ default: m.CodeUsage })))
const CodeJobs = lazy(() => import('../../../components/code/CodeJobs').then((m) => ({ default: m.CodeJobs })))
const CodeChats = lazy(() => import('../../../components/code/CodeChats').then((m) => ({ default: m.CodeChats })))
const CodeSideChat = lazy(() => import('../../../components/code/CodeSideChat').then((m) => ({ default: m.CodeSideChat })))
const CodeHistory = lazy(() => import('../../../components/code/CodeHistory').then((m) => ({ default: m.CodeHistory })))
const CodeTerminal = lazy(() => import('../../../components/code/CodeTerminal').then((m) => ({ default: m.CodeTerminal })))
const WorkspaceActions = lazy(() => import('../../../components/agent/summary/WorkspaceActions').then((m) => ({ default: m.WorkspaceActions })))
const WorkspaceGitPanel = lazy(() => import('../../../components/agent/summary/WorkspaceGit').then((m) => ({ default: m.WorkspaceGitPanel })))
const WorkspacePullRequests = lazy(() => import('../../../components/agent/summary/WorkspacePullRequests').then((m) => ({ default: m.WorkspacePullRequests })))
const CodeGithubLinks = lazy(() => import('../../../components/code/CodeGithubLinks').then((m) => ({ default: m.CodeGithubLinks })))
const CodeGithubReview = lazy(() => import('../../../components/code/CodeGithubReview').then((m) => ({ default: m.CodeGithubReview })))

export function CodeTabTools({
  controller,
  tab,
  visible,
}: {
  controller: CodePanelController
  tab: CodeTab
  visible: boolean
}) {
  const { status, userName, ws, teamId, task, sessionId, projectId } = controller.input
  const {
    project,
    paneId,
    active,
    scope,
    terminal,
    label,
    cover,
    canUseTerminal,
    canBrowse,
    retention,
    layout,
    repository,
    repo,
    shared,
    hide,
  } = controller.view
  const { browser, choose, side, close, attach, moveToDrawer, closeTerminal } =
    controller.navigation
  const resource = tab.resource
  const toolRepo = 'repository' in resource ? resource.repository : undefined

  return (
    <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Loading…')}</p>}>
      {resource.kind === 'attempts' && (
        <CodeAttempts
          teamId={teamId}
          projectId={projectId}
          sessionId={sessionId}
          side={side}
          open={(id) => ws.workspaceActions.selectSession(id, { teamId })}
        />
      )}
      {(resource.kind === 'subagents' || resource.kind === 'chats') && (
        <CodeChats
          teamId={teamId}
          task={task}
          open={side}
          tree={resource.kind === 'subagents'}
          promote={(id) => ws.workspaceActions.selectSession(id, { teamId })}
        />
      )}
      {resource.kind === 'side' && resource.sessionId !== sessionId && (
        <CodeSideChat
          teamId={teamId}
          sessionId={resource.sessionId}
          ws={ws}
          userName={userName}
          hide={hide}
          share={(text) => {
            attach(text)
            hide()
          }}
          close={() => close([tab.id])}
          open={choose}
        />
      )}
      {resource.kind === 'usage' && (
        <CodeUsage
          {...shared}
          query={status}
          task={task}
          project={project?.name}
          active={active && visible}
          attach={(text) => {
            attach(text)
            hide()
          }}
          computer={label}
          refresh={() => {
            void retention.refetch()
            void layout.refetch()
          }}
        />
      )}
      {resource.kind === 'jobs' && (
        <CodeJobs
          key={scope}
          teamId={teamId}
          task={task}
          active={active && visible}
          canIsolate={!!repo}
          project={project?.name ?? projectId}
          computer={label}
          open={(id) => ws.workspaceActions.selectSession(id, { teamId })}
          watches={repo?.remotes.length ? () => choose({ kind: 'links', repository }) : undefined}
        />
      )}
      {resource.kind === 'history' && <CodeHistory {...shared} />}
      {resource.kind === 'git' && (
        <WorkspaceGitPanel
          {...shared}
          repository={toolRepo}
          onReviewCommit={(commit) =>
            choose({ kind: 'diff', selection: { mode: 'commit', commit, repository: toolRepo } })
          }
        />
      )}
      {resource.kind === 'links' && (
        <CodeGithubLinks
          {...shared}
          repository={toolRepo}
          projectName={project?.name ?? projectId}
          open={choose}
          onLink={(url) => ws.stableOpenSessionResource(url, true)}
          start={(url) => {
            newCodeDraft(
              teamId,
              paneId,
              projectId,
              'Review ' + url + ' and suggest the next steps.',
            )
            ws.workspaceActions.selectSession(null, {
              teamId,
              draftSurface: draftSurface(teamId, paneId),
            })
          }}
        />
      )}
      {resource.kind === 'pull' && (
        <CodeGithubReview
          {...shared}
          repository={toolRepo}
          resourceId={resource.resourceId}
          attach={attach}
          onLink={(url) => ws.stableOpenSessionResource(url, true)}
          onBack={() => choose({ kind: 'links', repository: toolRepo })}
        />
      )}
      {resource.kind === 'pulls' && (
        <WorkspacePullRequests
          codePanel
          {...shared}
          repository={toolRepo}
          onOpenLink={(url) => ws.stableOpenSessionResource(url, true)}
        />
      )}
      {resource.kind === 'actions' && (
        <WorkspaceActions
          {...shared}
          projectId={projectId}
          repository={toolRepo}
          processes={{ list: terminal.terms, show: moveToDrawer, stop: closeTerminal }}
          onTerminal={
            canUseTerminal
              ? (id, name, revision) => {
                  terminal.add(id, toolRepo, true, { name, revision })
                  if (cover) hide()
                }
              : undefined
          }
        />
      )}
      {resource.kind === 'terminal' && (
        <CodeTerminal
          {...shared}
          openBrowser={canBrowse ? browser : undefined}
          terminal={terminal}
          attach={attach}
          tabId={resource.terminalId}
          move={moveToDrawer}
          close={closeTerminal}
        />
      )}
    </Suspense>
  )
}
