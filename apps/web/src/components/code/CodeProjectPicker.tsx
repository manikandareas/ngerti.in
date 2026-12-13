import { useComputerLabel } from './useComputerLabel'
import { AppSelect } from '../ui/select'
import { t } from '../../i18n'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { AddProjectButton, ProjectSettingsButton } from '../sidebar/project-actions'
import type { CodeHost } from '../../app/workspace/code/CodeContext'

export function CodeProjectPicker({
  teamId,
  host,
  issue,
  resetModel,
  runtimeLabel,
}: {
  teamId: string
  host: CodeHost
  issue?: string
  resetModel?: () => void
  runtimeLabel?: string
}) {
  const { data, isError, refetch } = useProjectRegistry(teamId)
  const projects = data?.filter((project) => !project.archivedAt && !project.unregisteredAt)
  const computerLabel = useComputerLabel(teamId)
  const draft = host.draft

  if (!draft) return null

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-secondary">
      <span>{t('Project')}</span>
      <AppSelect
        ariaLabel={t('Project')}
        size="sm"
        value={host.project?.id ?? ''}
        className="min-w-0"
        triggerClassName="max-w-80"
        options={[
          { value: '', label: t('Choose a project') },
          ...(projects ?? []).map((project) => ({
            value: project.id,
            label: project.name + ' · ' + computerLabel(project.computer),
            description: project.rootPath,
          })),
        ]}
        onValueChange={(value) => {
          if (value === draft.projectId) return
          const target = projects?.find((project) => project.id === value)

          host.chooseDraft({
            ...draft,
            projectId: target?.id,
            inheritCheckout: undefined,
            bot: undefined,
            models: undefined,
            comparisonId: undefined,
            selection: { mode: target?.settings.workspaceMode ?? 'root' },
          })
        }}
      />
      <AddProjectButton teamId={teamId} />
      {host.project && (
        <>
          <ProjectSettingsButton teamId={teamId} project={host.project} />
          {!draft.models?.length && !draft.comparisonId && (
            <CodeTaskRunner host={host} runtimeLabel={runtimeLabel} />
          )}
          <span className="min-w-0 truncate" title={host.project.rootPath}>
            {host.project.rootPath}
          </span>
        </>
      )}
      {host.project && issue && (
        <div role="alert" className="flex basis-full flex-wrap items-center gap-2">
          {issue}
          {resetModel && (
            <button type="button" className="underline" onClick={resetModel}>
              {t('Use runtime defaults')}
            </button>
          )}
        </div>
      )}
      {isError ? (
        <button type="button" onClick={() => void refetch()}>
          {t('Retry')}
        </button>
      ) : draft.projectId && data && !host.project ? (
        <span role="alert">
          {t('Project unavailable. Choose another project or restore access.')}
        </span>
      ) : (
        projects?.length === 0 && (
          <span>{t('Open a folder, clone a repository or create a project to start.')}</span>
        )
      )}
    </div>
  )
}

function CodeTaskRunner({ host, runtimeLabel }: { host: CodeHost; runtimeLabel?: string }) {
  const { draft, bot, bots = [], checkingBots, retryBots } = host

  if (!draft) return null
  const permission = (mode: 'auto' | 'bypass') =>
    mode === 'bypass' ? t('Full Access') : t('Auto Mode')
  const unavailable = draft.bot && !bot

  return (
    <>
      <AppSelect
        ariaLabel={t('Run with')}
        triggerClassName="max-w-52"
        size="sm"
        value={unavailable ? 'unavailable' : (bot?.id ?? '')}
        options={[
          {
            value: '',
            label: t('Direct harness'),
            description: t('Choose a runtime and a connection for this Task.'),
          },
          ...(unavailable
            ? [
                {
                  value: 'unavailable',
                  label: checkingBots ? t('Checking Bot…') : t('Choose the Bot again'),
                  disabled: true,
                },
              ]
            : []),
          ...bots.map((row) => ({
            value: row.id,
            label: row.name,
            description: [
              row.agentRuntime,
              row.pick.model,
              row.providerConnectionId && t('API Key'),
              permission(row.permissionMode),
              bots.some((other) => other.id !== row.id && other.name === row.name) &&
                row.id.slice(-6),
            ]
              .filter(Boolean)
              .join(' · '),
          })),
        ]}
        onValueChange={(value) => {
          const selected = bots.find((row) => row.id === value)

          if (value && !selected) return
          host.chooseDraft({
            ...draft,
            bot: selected ? { id: selected.id, revision: selected.revision } : undefined,
          })
        }}
      />
      {bot && (
        <span title={t('Connection and permissions come from the selected Bot.')}>
          {[
            runtimeLabel ?? bot.agentRuntime,
            bot.providerConnectionId && t('API Key'),
            permission(bot.permissionMode),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
      {retryBots && (
        <button type="button" onClick={retryBots}>
          {t('Retry loading Bots')}
        </button>
      )}
    </>
  )
}
