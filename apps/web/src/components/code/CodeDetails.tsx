import { useDetailPreferences } from './useDetailPreferences'
import { CustomizeDetails } from './CustomizeDetails'
import { WorkspaceRetention } from '../agent/summary/WorkspaceRetention'
import type { WorkspaceRetention as Retention } from '../../lib/projectWorkspace'
import { CodeToolbox } from './CodeToolbox'
import { CodeHealthSummary } from './CodeHealthSummary'
import type { CodeStatusQuery } from './useCodeStatus'
import { CodeEditorMenu } from './CodeEditorMenu'
import { SlidersHorizontal } from './icons'
import { t } from '../../i18n'
import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { ProjectWorkspaceSection } from '../agent/summary/ProjectWorkspaceSection'
import { ProjectSettingsButton } from '../sidebar/project-actions'
import { IconButton } from '../ui/icon-button'
import { useComputerLabel } from './useComputerLabel'
import { resourceIcons, resourceLabel } from './codeResourceLabels'
import type { useCodeTerminals } from './useCodeTerminals'
import type { CodeResource } from '../../app/workspace/code/codeTabs'
import type { WorkspaceBinding, WorkspaceGit } from '../../lib/projectWorkspace'
import type { AgentConversation } from '../../api'

export function CodeDetails({
  retention,
  teamId,
  sessionId,
  status,
  terminals,
  openBrowser,
  attach,
  task,
  binding,
  projectId,
  repository,
  repositories,
  onRepository,
  git,
  retained,
  ready,
  error,
  onRetry,
  open,
  onSession,
  onLink,
  canFork,
}: {
  attach: (text: string) => void
  status: CodeStatusQuery
  terminals: ReturnType<typeof useCodeTerminals>['terms']
  openBrowser: (url: string) => void
  teamId: string
  sessionId: string
  task: AgentConversation
  binding: WorkspaceBinding
  projectId: string
  repository?: string
  repositories: { relativePath: string }[]
  onRepository: (value: string) => void
  retention?: Retention
  git?: Extract<WorkspaceGit, { available: true }>
  retained: boolean
  ready: boolean
  error: boolean
  onRetry: () => void
  open: (resource: CodeResource) => void
  onSession: (id: string) => void
  onLink: (url: string) => void
  canFork: boolean
}) {
  const project = useCodeHost()?.project
  const label = useComputerLabel(teamId)
  const preferences = useDetailPreferences(teamId)
  const { pref, customize, setCustomize } = preferences
  const host = status.isSuccess && status.data.revision === 1 ? status.data.host : undefined
  const links = terminals.flatMap((term) =>
    term.exit !== undefined || term.state === 'expired'
      ? []
      : (term.servers ?? []).map((url) => ({ url, term })),
  )
  const actions: CodeResource[] = retained
    ? [{ kind: 'diff', selection: { mode: 'run', repository } }]
    : [
        { kind: 'files' },
        { kind: 'search' },
        ...(host?.browser
          ? [{ kind: 'browser' as const, tab: '', profile: 'private' as const }]
          : []),
        { kind: 'actions', repository },
        { kind: 'history' },
        { kind: 'jobs' },
        { kind: 'subagents' },
        { kind: 'chats' },
      ]

  if (
    !retained &&
    (task.runtimeState?.canOpenDesktop || task.runtimeState?.tools?.some((row) => row.desktop))
  )
    actions.push({ kind: 'device' })
  if (git && !retained) {
    actions.push(
      { kind: 'attempts' },
      { kind: 'git', repository },
      { kind: 'diff', selection: { mode: 'working', repository } },
      { kind: 'diff', selection: { mode: 'run', repository } },
    )
    if (git.remotes.length)
      actions.push({ kind: 'links', repository }, { kind: 'pulls', repository })
  }

  return (
    <div className="flex flex-col gap-2 px-3 pb-4 text-xs">
      <div className="flex items-center gap-1">
        <span className="mr-auto truncate text-[13px] font-medium text-main">
          {project?.icon} {project?.name ?? t('Project')}
        </span>
        {project && <ProjectSettingsButton teamId={teamId} project={project} />}
        <IconButton
          label={t('Customize details')}
          size="sm"
          icon={<SlidersHorizontal />}
          onClick={() => setCustomize(!customize)}
        />
      </div>
      {task.isOwner && <CodeHealthSummary query={status} open={() => open({ kind: 'usage' })} />}
      {task.isOwner && ready && !retained && (
        <CodeToolbox teamId={teamId} task={task} attach={attach} />
      )}
      {task.isOwner && ready && retention?.managed && (
        <details
          key={retention.workspaceId}
          open={retained || undefined}
          className="border-t border-line-control py-1 text-secondary"
        >
          <summary className="cursor-pointer py-1 text-main">
            {retained
              ? t('Restore worktree')
              : retention.cleanupExcluded
                ? t('Worktree · protected')
                : t('Worktree cleanup')}
          </summary>
          <WorkspaceRetention teamId={teamId} sessionId={sessionId} retention={retention} />
        </details>
      )}
      {task.projectRecoveryId && (
        <button
          className="rounded-md bg-status-warning/10 p-2 text-left"
          onClick={() => open({ kind: 'history' })}
        >
          {t('Sending paused · check recovery')}
        </button>
      )}
      {customize && <CustomizeDetails {...preferences} />}
      {error && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg bg-state-selected p-2 text-left"
        >
          {t('Checkout unavailable. Retry')}
        </button>
      )}
      {!ready && !error && <p role="status">{t('Checking workspace…')}</p>}
      {pref.order
        .filter((name) => !pref.hidden.includes(name))
        .map((name) => {
          if (name === 'computer')
            return (
              <div key={name} className="grid gap-1 py-1">
                <span className="truncate">{label(binding.computer)}</span>
                {ready && !retained && <CodeEditorMenu {...{ teamId, sessionId, binding }} />}
                {!retained && host?.exec && links.length > 0 && (
                  <div className="grid gap-1.5 py-1">
                    <span className="font-medium text-main">{t('Terminal links')}</span>
                    {links.map(({ term, url }) => (
                      <div className="grid gap-0.5" key={term.id + url}>
                        <span className="truncate text-tertiary">
                          {term.title}
                          {term.state === 'detached' ? ' · ' + t('Detached') : ''}
                        </span>
                        <div className="flex items-center gap-2">
                          {host.browser ? (
                            <button
                              type="button"
                              className="truncate text-left hover:underline"
                              title={t('Open in Browser')}
                              onClick={() => openBrowser(url)}
                            >
                              {url}
                            </button>
                          ) : (
                            <span className="truncate">{url}</span>
                          )}
                          <button
                            type="button"
                            className="ml-auto shrink-0 text-tertiary hover:underline"
                            onClick={() => void navigator.clipboard.writeText(url)}
                          >
                            {t('Copy address')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <span title={binding.path} className="break-all text-tertiary">
                  {binding.path}
                </span>
              </div>
            )
          if (name === 'repository')
            return !retained && (repositories.length || git) ? (
              <div key={name} className="grid gap-2 border-t border-line-control py-2">
                {repositories.length > 0 && (
                  <label className="grid gap-1">
                    {t('Repository')}
                    <select
                      className="min-w-0 rounded-md border border-line-control bg-surface px-2 py-1.5"
                      value={repository ?? ''}
                      onChange={(e) => onRepository(e.target.value)}
                    >
                      {repositories.map((row) => (
                        <option key={row.relativePath} value={row.relativePath}>
                          {row.relativePath}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {git && (
                  <>
                    <button
                      type="button"
                      className="truncate text-left hover:underline"
                      onClick={() => open({ kind: 'git', repository })}
                    >
                      {git.branch || t('Detached HEAD')}
                    </button>
                    <button
                      type="button"
                      className="text-left text-tertiary hover:underline"
                      onClick={() =>
                        open({ kind: 'diff', selection: { mode: 'working', repository } })
                      }
                    >
                      {git.files.length
                        ? String(git.files.length) +
                          (git.truncated ? '+' : '') +
                          ' ' +
                          t('changed files')
                        : t('No changes')}
                    </button>
                  </>
                )}
              </div>
            ) : null
          if (name === 'tools')
            return ready ? (
              <div key={name} className="grid border-t border-line-control pt-2">
                {actions.map((action, i) => {
                  const Icon = resourceIcons[action.kind]

                  return (
                    <button
                      key={i}
                      type="button"
                      className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-state-hover"
                      onClick={() => open(action)}
                    >
                      <Icon className="size-4 text-tertiary" />
                      {action.kind === 'diff' && action.selection.mode === 'run'
                        ? t('Turn history')
                        : resourceLabel(action)}
                    </button>
                  )
                })}
              </div>
            ) : null

          return (
            <ProjectWorkspaceSection
              key={name}
              detailsOnly={{ retained }}
              teamId={teamId}
              sessionId={sessionId}
              projectId={projectId}
              {...binding}
              projectFork={task.projectFork}
              parentSessionId={task.parentSessionId}
              canFork={canFork}
              onOpenSession={onSession}
              onOpenSideSession={(sessionId) => open({ kind: 'side', sessionId })}
              onOpenLink={onLink}
            />
          )
        })}
    </div>
  )
}
