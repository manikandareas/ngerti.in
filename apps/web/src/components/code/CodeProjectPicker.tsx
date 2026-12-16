import { t } from '../../i18n'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { CodeProjectMenu } from '../sidebar/CodeProjectMenu'
import { ProjectMark } from '../sidebar/ProjectMark'
import { Button } from '../ui/button'

import { ChevronDown, Folder, Laptop } from './icons'
import { useComputerLabel } from './useComputerLabel'

import type { CodeHost } from '../../app/workspace/code/CodeContext'
import type { ThisComputer } from '../../lib/agentName'
import type { Project } from '../../lib/projectRegistry'

type ProjectPickerProps = { teamId: string; host: CodeHost }

function chooseProject(host: CodeHost, target?: Project) {
  const { draft } = host

  if (!draft || draft.launching || !target || target.id === draft.projectId) return
  host.chooseDraft({
    ...draft,
    projectId: target.id,
    inheritCheckout: undefined,
    bot: undefined,
    models: undefined,
    comparisonId: undefined,
    selection: { mode: target.settings.workspaceMode ?? 'root' },
  })
}

export function CodeProjectPicker({
  teamId,
  host,
  issue,
  localAlternative,
  resetModel,
}: ProjectPickerProps & {
  issue?: string
  localAlternative?: ThisComputer
  resetModel?: () => void
}) {
  const { data, isError, refetch } = useProjectRegistry(teamId)
  const draft = host.draft

  if (!draft) return null

  const project = host.project
  const localProject =
    localAlternative &&
    project?.computer.ownerId === localAlternative.userId &&
    data?.find(
      (row) =>
        !row.archivedAt &&
        !row.unregisteredAt &&
        row.computer.ownerId === localAlternative.userId &&
        row.computer.deviceId === localAlternative.deviceId &&
        row.rootPath === project.rootPath,
    )

  return (
    <div className="mb-4 grid justify-items-center gap-2 text-center text-[13px] text-secondary">
      <h1 className="flex max-w-full flex-wrap items-center justify-center gap-x-1 text-lg font-medium tracking-tight text-secondary">
        {t('New task in')}
        <DraftProjectMenu teamId={teamId} host={host} showComputer={Boolean(localAlternative)} />
      </h1>
      {host.project && issue && (
        <div role="alert" className="flex flex-wrap items-center justify-center gap-2">
          {issue}
          {localProject && (
            <Button
              variant="secondary"
              size="sm"
              title={localProject.rootPath}
              disabled={Boolean(draft.launching)}
              onClick={() => chooseProject(host, localProject)}
            >
              {t('Use local project')}
            </Button>
          )}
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
  showComputer = device,
}: ProjectPickerProps & { device?: boolean; showComputer?: boolean }) {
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
      showComputer={showComputer}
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
      onChoose={(target) => chooseProject(host, target)}
    />
  )
}
