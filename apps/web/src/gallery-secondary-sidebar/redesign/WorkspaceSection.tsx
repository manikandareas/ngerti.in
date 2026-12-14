// Redesign: a Task's project workspace on its sidebar's Task tab. Each row opens one of the
// production workspace tools in the tab's place, as a file opens in the Files tab.
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, FileDiff, FolderGit2, GitBranch, GitPullRequest, Play } from 'lucide-react'
import { useMemo } from 'react'

import { WorkspaceActions } from '../../components/agent/summary/WorkspaceActions'
import { WorkspaceChanges } from '../../components/agent/summary/WorkspaceChanges'
import { WorkspaceGitPanel } from '../../components/agent/summary/WorkspaceGit'
import { WorkspacePullRequests } from '../../components/agent/summary/WorkspacePullRequests'
import { Tooltip } from '../../components/ui/tooltip'
import {
  workspaceBindingQueryKey,
  workspaceGit,
  workspaceRepositories,
} from '../../lib/projectWorkspace'
import { TEAM } from '../fixtures'

import { Chevron, Row, Section } from './sections'
import { fromNow } from '../../components/secondary-sidebar/rowLabels'
import { iconButton } from '../../components/secondary-sidebar/rows'

import type { AgentConversation } from '../../api'
import type { DiffSelection } from '../../lib/projectWorkspace'

export type Workspace = NonNullable<AgentConversation['workspace']> & {
  computer: { ownerId: string; deviceId: string }
}
export type WorkspaceView = 'git' | 'changes' | 'pulls' | 'actions'

const VIEWS = {
  git: { Icon: GitBranch, title: 'Git' },
  changes: { Icon: FileDiff, title: 'Changes' },
  pulls: { Icon: GitPullRequest, title: 'Pull requests' },
  actions: { Icon: Play, title: 'Actions' },
} as const

const folderName = (path: string) => path.split('/').findLast(Boolean) ?? path

/**
 * The workspace's binding, repository and git state, under the production tools' query keys so
 * the rows and the tools they open read one cache.
 * shortcut: takes the first repository; a workspace with several needs the production picker.
 */
function useWorkspace(sessionId: string, workspace: Workspace) {
  const { path, workspaceId } = workspace
  const { ownerId, deviceId } = workspace.computer
  // Stable, as the production section keeps it: the tools key their effects on it.
  const binding = useMemo(
    () => ({ path, workspaceId, computer: { ownerId, deviceId } }),
    [path, workspaceId, ownerId, deviceId],
  )
  const base = workspaceBindingQueryKey(TEAM, sessionId, binding)
  const layout = useQuery({
    queryKey: [...base, 'repositories'],
    queryFn: () => workspaceRepositories(TEAM, sessionId),
    retry: false,
    staleTime: 5_000,
  })
  const repository = layout.data?.repositories[0]?.relativePath
  const git = useQuery({
    queryKey: [...base, 'git', repository],
    queryFn: () => workspaceGit(TEAM, sessionId, repository),
    enabled: layout.isFetched,
    retry: false,
  })

  return { binding, repository, git: git.data?.available ? git.data : undefined }
}

export function WorkspaceSection({
  sessionId,
  workspace,
  onOpen,
  onBrowse,
}: {
  sessionId: string
  workspace: Workspace
  onOpen: (view: WorkspaceView) => void
  /** The folder's files, in the Files tab. */
  onBrowse: () => void
}) {
  const { git } = useWorkspace(sessionId, workspace)
  const last = git?.history[0]
  const changed = git?.files.length ?? 0
  const files = changed === 1 ? 'file' : 'files'

  return (
    <Section id="workspace" title="Workspace">
      <ul>
        <Row
          icon={<FolderGit2 />}
          title={folderName(workspace.path)}
          note={workspace.path}
          onClick={onBrowse}
          end={<Chevron open={false} />}
        />
        <Row
          icon={<GitBranch />}
          title={git?.branch ?? 'Git'}
          note={last ? `${last.title} · ${fromNow(last.time)}` : 'Branches and history'}
          onClick={() => onOpen('git')}
          end={<Chevron open={false} />}
        />
        <Row
          icon={<FileDiff />}
          title={changed ? `${String(changed)} changed ${files}` : 'No changes'}
          note="Review, stage and commit"
          onClick={() => onOpen('changes')}
          end={<Chevron open={false} />}
        />
        <Row
          icon={<GitPullRequest />}
          title="Pull requests"
          note="Open or update one from this branch"
          onClick={() => onOpen('pulls')}
          end={<Chevron open={false} />}
        />
        {workspace.projectId && (
          <Row
            icon={<Play />}
            title="Actions"
            note="The project's own commands"
            onClick={() => onOpen('actions')}
            end={<Chevron open={false} />}
          />
        )}
      </ul>
    </Section>
  )
}

/** One workspace tool, in the Task tab's place, under a header that leads back. */
export function WorkspaceDetail({
  sessionId,
  workspace,
  view,
  selection,
  onBack,
  onReviewCommit,
  onTerminal,
  onOpenLink,
}: {
  sessionId: string
  workspace: Workspace
  view: WorkspaceView
  /** The commit Git asked to review, for Changes. */
  selection?: DiffSelection
  onBack: () => void
  onReviewCommit: (commit: string) => void
  onTerminal: () => void
  onOpenLink: (url: string) => void
}) {
  const { binding, repository, git } = useWorkspace(sessionId, workspace)
  const { Icon, title } = VIEWS[view]
  const tool = { binding, teamId: TEAM, sessionId, repository }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
        <Tooltip side="bottom" content="Back">
          <button type="button" aria-label="Back to Task" onClick={onBack} className={iconButton}>
            <ArrowLeft className="size-4" />
          </button>
        </Tooltip>
        <span className="ssr-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-main">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-main">{title}</p>
          <p className="truncate text-[11.5px] text-tertiary">
            {[folderName(workspace.path), git?.branch].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>
      {/* The production tools as they are: only their place is new. */}
      <div className="mx-3 mb-3 min-h-0 flex-1 overflow-y-auto rounded-2xl bg-[rgba(var(--color-text-base),0.04)] p-3">
        {view === 'git' && <WorkspaceGitPanel {...tool} onReviewCommit={onReviewCommit} />}
        {view === 'changes' && (
          <WorkspaceChanges
            key={selection?.commit ?? 'working'}
            {...tool}
            initial={selection}
            workspaceId={workspace.workspaceId}
            workspacePath={workspace.path}
          />
        )}
        {view === 'pulls' && <WorkspacePullRequests {...tool} onOpenLink={onOpenLink} />}
        {view === 'actions' && workspace.projectId && (
          <WorkspaceActions
            binding={binding}
            teamId={TEAM}
            sessionId={sessionId}
            projectId={workspace.projectId}
            onTerminal={onTerminal}
          />
        )}
      </div>
    </div>
  )
}
