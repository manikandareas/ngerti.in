import { CodeAttempts } from '../../../components/code/CodeAttempts'
import { CodeUsage } from '../../../components/code/CodeUsage'
import { CodeJobs } from '../../../components/code/CodeJobs'
import { CodeChats } from '../../../components/code/CodeChats'
import { CodeSideChat } from '../../../components/code/CodeSideChat'
import { CodeHistory } from '../../../components/code/CodeHistory'
import { CodeTerminal } from '../../../components/code/CodeTerminal'
import { WorkspaceActions } from '../../../components/agent/summary/WorkspaceActions'
import { WorkspaceGitPanel } from '../../../components/agent/summary/WorkspaceGit'
import { WorkspacePullRequests } from '../../../components/agent/summary/WorkspacePullRequests'
import { CodeGithubLinks } from '../../../components/code/CodeGithubLinks'
import { CodeGithubReview } from '../../../components/code/CodeGithubReview'
import { newCodeDraft, draftSurface } from './workMode'
import type { CodeTab } from './codeTabs'
import type { CodePanelController } from './usePanelNavigation'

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
    <>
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
    </>
  )
}
