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

import { useState } from 'react'
import { t } from '../../i18n'
import { WorkspaceRetention } from '../agent/summary/WorkspaceRetention'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'

import { CodeEditorMenu } from './CodeEditorMenu'
import { CodeHealthSummary } from './CodeHealthSummary'
import { CodeProjectScripts } from './CodeProjectScripts'
import { CodeRepositoryDetails } from './CodeRepositoryDetails'
import { CodeToolbox } from './CodeToolbox'
import { CustomizeDetails } from './CustomizeDetails'
import { SlidersHorizontal, ChevronDown, Folder, Laptop, Globe } from './icons'
import { useDetailPreferences } from './useDetailPreferences'

import type { CodeStatusQuery } from './useCodeStatus'
import type { WorkspaceRetention as Retention } from '../../lib/projectWorkspace'

export function CodeDetails({
  retention,
  teamId,
  sessionId,
  status,
  terminals,
  openBrowser,
  tools,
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
  tools: [string, CodeResource][]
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
  const { pref, card, menu, customize, setCustomize } = preferences
  const host = status.isSuccess && status.data.revision === 1 ? status.data.host : undefined
  const links = terminals.flatMap((term) =>
    term.exit !== undefined || term.state === 'expired'
      ? []
      : (term.servers ?? []).map((url) => ({ url, term })),
  )
  const actions = tools
    .map(([, resource]) => resource)
    .filter((resource) => resource.kind !== 'usage' && resource.kind !== 'terminal')

  if (git && !retained) actions.push({ kind: 'diff', selection: { mode: 'run', repository } })
  const [expanded, setExpanded] = useState(false)
  const choose = (resource: CodeResource) => {
    setExpanded(false)
    open(resource)
  }
  const showComputer = !pref.hidden.includes('computer')
  const showRepository = !pref.hidden.includes('repository') && !retained
  const computer = showComputer ? label(binding.computer) : (project?.name ?? t('Task details'))

  const workspaceMenu = (
    <Popover open={expanded} onOpenChange={setExpanded}>
      <div className="relative flex min-w-0 items-center">
        <PopoverTrigger
          aria-label={`${t('More task details')} · ${computer}`}
          title={binding.path}
          render={<Button variant="plain" className="code-detail-row w-full" />}
        >
          {showComputer ? <Laptop /> : <Folder />}
          <span className="min-w-0 flex-1 truncate">{computer}</span>
          {ready && !retained && <span aria-hidden className="w-7 shrink-0" />}
          <ChevronDown size={15} />
        </PopoverTrigger>
        {ready && !retained && (
          <Button
            variant="plain"
            className="code-detail-icon absolute right-[2.125rem]"
            aria-label={t('Open project folder')}
            title={binding.path}
            onClick={() => open({ kind: 'files' })}
          >
            <Folder size={16} />
          </Button>
        )}
      </div>
      <PopoverContent align="end" className="w-[19rem]">
        <PopoverTitle className="sr-only">{t('Task details')}</PopoverTitle>
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto p-2 text-xs text-secondary scrollbar-thin">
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
          {task.isOwner && (
            <CodeHealthSummary query={status} open={() => choose({ kind: 'usage' })} />
          )}
          {task.isOwner && ready && !retained && (
            <CodeToolbox teamId={teamId} task={task} attach={attach} />
          )}
          {task.isOwner && ready && retention?.managed && !retained && (
            <details
              key={retention.workspaceId}
              className="border-t border-line-control py-1 text-secondary"
            >
              <summary className="cursor-pointer py-1 text-main">
                {retention.cleanupExcluded ? t('Worktree · protected') : t('Worktree cleanup')}
              </summary>
              <WorkspaceRetention teamId={teamId} sessionId={sessionId} retention={retention} />
            </details>
          )}

          {customize && <CustomizeDetails {...preferences} />}
          {showComputer && <span className="break-all px-1 text-tertiary">{binding.path}</span>}

          {menu
            .filter((name) => !pref.hidden.includes(name))
            .map((name) => {
              if (name === 'tools')
                return ready ? (
                  <div key={name} className="grid border-t border-line-control pt-2">
                    {actions.map((action, i) => {
                      const Icon = resourceIcons[action.kind]

                      return (
                        <Button
                          variant="plain"
                          key={i}
                          type="button"
                          className="flex items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-state-hover"
                          onClick={() => choose(action)}
                        >
                          <Icon className="size-4 text-tertiary" />
                          {action.kind === 'diff' && action.selection.mode === 'run'
                            ? t('Turn history')
                            : resourceLabel(action)}
                        </Button>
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
                  onOpenSideSession={(sessionId) => choose({ kind: 'side', sessionId })}
                  onOpenLink={onLink}
                />
              )
            })}
        </div>
      </PopoverContent>
    </Popover>
  )

  return (
    <div className="code-detail-card grid divide-y divide-line-control/70 text-[13px] font-medium text-secondary">
      {task.projectRecoveryId && (
        <Button
          variant="plain"
          className="m-2 rounded-lg bg-status-warning/10 p-2 text-left"
          onClick={() => open({ kind: 'history' })}
        >
          {t('Sending paused · check recovery')}
        </Button>
      )}
      {error && (
        <Button variant="ghost" size="sm" onClick={onRetry}>
          {t('Checkout unavailable. Retry')}
        </Button>
      )}
      {!ready && !error && (
        <p className="px-4 py-2 text-xs" role="status">
          {t('Checking workspace…')}
        </p>
      )}
      {card.map((name) => {
        if (name === 'repository' && ready && showRepository && (repositories.length > 0 || git))
          return (
            <CodeRepositoryDetails
              key={name}
              {...{ teamId, sessionId, binding, repository, repositories, onRepository, git, open }}
            />
          )
        if (name !== 'computer') return null

        return (
          <div key={name} className="grid min-w-0 py-2">
            {workspaceMenu}
            {showComputer && ready && !retained && (
              <>
                <CodeEditorMenu card {...{ teamId, sessionId, binding }} />
                {project && task.isOwner && (
                  <CodeProjectScripts
                    teamId={teamId}
                    project={project}
                    openActions={() => open({ kind: 'actions', repository })}
                  />
                )}
              </>
            )}
          </div>
        )
      })}
      {retained && retention?.managed && task.isOwner && (
        <div className="p-2 text-xs font-normal">
          <WorkspaceRetention teamId={teamId} sessionId={sessionId} retention={retention} />
        </div>
      )}
      {ready && showComputer && !retained && host?.exec && links.length > 0 && (
        <div className="grid min-w-0 gap-0.5 py-2">
          <span className="px-2 py-1 text-xs text-tertiary">{t('Servers')}</span>
          {links.map(({ term, url }) => (
            <div className="flex min-w-0 items-center gap-1" key={term.id + url}>
              <Button
                variant="plain"
                className="code-detail-row flex-1"
                title={`${term.title} · ${url}`}
                onClick={() => (host.browser ? openBrowser(url) : onLink(url))}
              >
                <Globe />
                <span className="truncate">{url}</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void navigator.clipboard.writeText(url)}
                aria-label={`${t('Copy address')} · ${url}`}
              >
                {t('Copy')}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
