import { ComparePicker } from './CodeModelCompare'
import { t } from '../../i18n'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { CodeProjectMenu } from '../sidebar/CodeProjectMenu'
import { ProjectMark } from '../sidebar/ProjectMark'
import { Button } from '../ui/button'
import { AppSelect } from '../ui/select'

import { ChevronDown, Folder, Laptop, UserRoundCheck } from './icons'
import { useComputerLabel } from './useComputerLabel'

import type { CodeHost } from '../../app/workspace/code/CodeContext'

type ProjectPickerProps = { teamId: string; host: CodeHost }

export function CodeProjectPicker({
  teamId,
  host,
  issue,
  resetModel,
}: ProjectPickerProps & {
  issue?: string
  resetModel?: () => void
}) {
  const { data, isError, refetch } = useProjectRegistry(teamId)
  const draft = host.draft

  if (!draft) return null

  return (
    <div className="mb-4 grid justify-items-center gap-2 text-center text-[13px] text-secondary">
      <h1 className="flex max-w-full flex-wrap items-center justify-center gap-x-1 text-lg font-medium tracking-tight text-secondary">
        {t('New task in')}
        <DraftProjectMenu teamId={teamId} host={host} />
      </h1>
      {host.project && issue && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-2">
          {issue}
          {resetModel && (
            <Button variant="plain" className="underline" onClick={resetModel}>
              {t('Use runtime defaults')}
            </Button>
          )}
        </div>
      )}
      {isError ? (
        <Button variant="ghost" size="sm" onClick={() => void refetch()}>
          {t('Retry')}
        </Button>
      ) : draft.projectId && data && !host.project ? (
        <span role="alert">
          {t('Project unavailable. Choose another project or restore access.')}
        </span>
      ) : (
        data?.every((p) => p.archivedAt || p.unregisteredAt) && (
          <span>{t('Open a folder, clone a repository or create a project to start.')}</span>
        )
      )}
    </div>
  )
}

// Each project is registered on one computer. Choose the pair together so
// changing computers never runs a task against an unrelated checkout.
export function DraftProjectMenu({
  teamId,
  host,
  device,
}: ProjectPickerProps & { device?: boolean }) {
  const { data } = useProjectRegistry(teamId)
  const computer = useComputerLabel(teamId)
  const { draft, project } = host

  if (!draft) return null
  const name = project ? computer(project.computer) : t('Device')
  const label = device ? t('Choose device and project') : t('Choose a project')

  return (
    <CodeProjectMenu
      teamId={teamId}
      projects={(data ?? []).filter((p) => !p.archivedAt && !p.unregisteredAt)}
      selected={project}
      showComputer={device}
      label={label}
      align={device ? 'start' : 'center'}
      trigger={
        device ? (
          <Button variant="plain" className="code-context-button code-device-control" title={name}>
            <Laptop />
            <span className="truncate">{name}</span>
            <ChevronDown size={13} />
          </Button>
        ) : (
          <Button
            variant="plain"
            className="inline-flex h-9 min-w-0 max-w-full items-center gap-2 rounded-lg px-2 font-semibold text-primary hover:bg-state-hover aria-expanded:bg-state-hover"
            title={project?.rootPath}
          >
            {project ? <ProjectMark project={project} /> : <Folder size={18} />}
            <span className="truncate">{project?.name ?? t('Choose a project')}</span>
            <ChevronDown className="shrink-0 text-tertiary" />
          </Button>
        )
      }
      onChoose={(target) => {
        if (!target || target.id === draft.projectId) return
        host.chooseDraft({
          ...draft,
          projectId: target.id,
          inheritCheckout: undefined,
          bot: undefined,
          models: undefined,
          comparisonId: undefined,
          selection: { mode: target.settings.workspaceMode ?? 'root' },
        })
      }}
    />
  )
}

export function CodeTaskRunner({ host, runtimeLabel }: { host: CodeHost; runtimeLabel?: string }) {
  const { draft, bot, bots = [], checkingBots, retryBots } = host

  if (
    !draft ||
    draft.models?.length ||
    draft.comparisonId ||
    (!bots.length && !draft.bot && !retryBots)
  )
    return null
  const permission = (mode: 'auto' | 'bypass') =>
    mode === 'bypass' ? t('Full Access') : t('Auto Mode')
  const unavailable = draft.bot && !bot

  return (
    <>
      <AppSelect
        ariaLabel={t('Run with')}
        variant="toolbar"
        icon={<UserRoundCheck size={15} />}
        valueLabel={!draft.bot ? t('Direct') : undefined}
        className="min-w-0 max-w-36"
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
        <span
          className="sr-only"
          title={t('Connection and permissions come from the selected Bot.')}
        >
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
        <Button variant="ghost" size="sm" onClick={retryBots}>
          {t('Retry loading Bots')}
        </Button>
      )}
    </>
  )
}

export function CodeDraftTools({
  runtimeLabel,
  ...props
}: Parameters<typeof ComparePicker>[0] & { runtimeLabel?: string }) {
  const { host, draft, project } = props

  return (
    <>
      <CodeTaskRunner host={host} runtimeLabel={runtimeLabel} />
      {!draft.bot && <ComparePicker key={draft.id + project.id} {...props} />}
    </>
  )
}
