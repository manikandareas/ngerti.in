import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { t } from '../../i18n'
import { WorkspaceRetention } from '../agent/summary/WorkspaceRetention'
import { Button } from '../ui/button'

import { CodeEditorMenu } from './CodeEditorMenu'
import { CodeProjectScripts } from './CodeProjectScripts'
import { CodeRepositoryDetails } from './CodeRepositoryDetails'
import { Globe } from './icons'
import { useDetailPreferences } from './useDetailPreferences'

import type { AgentConversation } from '../../api'
import type { CodeResource } from '../../app/workspace/code/codeTabs'
import type { WorkspaceBinding, WorkspaceGit } from '../../lib/projectWorkspace'
import type { WorkspaceRetention as Retention } from '../../lib/projectWorkspace'
import type { CodeStatusQuery } from './useCodeStatus'
import type { useCodeTerminals } from './useCodeTerminals'

export function CodeDetails({
  retention,
  teamId,
  sessionId,
  status,
  terminals,
  openBrowser,
  task,
  binding,
  repository,
  repositories,
  onRepository,
  git,
  retained,
  ready,
  error,
  onRetry,
  open,
  onLink,
}: {
  status: CodeStatusQuery
  terminals: ReturnType<typeof useCodeTerminals>['terms']
  openBrowser: (url: string) => void
  teamId: string
  sessionId: string
  task: AgentConversation
  binding: WorkspaceBinding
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
  onLink: (url: string) => void
}) {
  const project = useCodeHost()?.project
  const { pref, card } = useDetailPreferences(teamId)
  const host = status.isSuccess && status.data.revision === 1 ? status.data.host : undefined
  const links = terminals.flatMap((term) =>
    term.exit !== undefined || term.state === 'expired'
      ? []
      : (term.servers ?? []).map((url) => ({ url, term })),
  )
  const showComputer = !pref.hidden.includes('computer')
  const showRepository = !pref.hidden.includes('repository') && !retained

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
        if (name !== 'computer' || !showComputer || !ready || retained) return null

        return (
          <div key={name} className="grid min-w-0 py-2">
            <CodeEditorMenu card {...{ teamId, sessionId, binding }} />
            {project && task.isOwner && (
              <CodeProjectScripts
                teamId={teamId}
                project={project}
                openActions={() => open({ kind: 'actions', repository })}
              />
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
