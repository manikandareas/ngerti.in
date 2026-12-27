import clsx from 'clsx'
import { ChevronRight, Wrench } from 'lucide-react'

import { atlasErrorInfo } from '../../../host/atlas/error.ts'
import { t } from '../../i18n'
import { importProjectConfig, previewProjectConfig, repairProject } from '../../lib/projectRegistry'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { AppSelect } from '../ui/select'
import { toast } from '../ui/toast'

import { ProjectActionsEditor } from './ProjectActionsEditor'
import { labelClass, hintClass } from './projectActionStyles.ts'
import { ProjectRepositoriesEditor } from './ProjectRepositoriesEditor'

import type { ProjectSettingsModel } from './useProjectSettings.ts'

export function ProjectSettingsFields({ settings }: { settings: ProjectSettingsModel }) {
  const {
    name,
    setName,
    icon,
    setIcon,
    defaultAgent,
    setDefaultAgent,
    defaultModel,
    setDefaultModel,
    workspaceMode,
    setWorkspaceMode,
    cleanupDays,
    setCleanupDays,
    branchPrefix,
    setBranchPrefix,
    agents,
    models,
    repoSettings,
  } = settings

  return (
    <>
      <div className="grid grid-cols-[3.5rem_1fr] gap-2">
        <label className={labelClass}>
          {t('Icon')}
          <Input
            className="text-center"
            value={icon}
            onChange={(event) => setIcon(event.target.value)}
            maxLength={32}
            placeholder="📁"
          />
        </label>
        <label className={labelClass}>
          {t('Name')}
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={200}
            required
          />
        </label>
      </div>
      <label className={labelClass}>
        {t('Default agent')}
        <AppSelect
          size="sm"
          className="min-w-0"
          value={defaultAgent}
          onValueChange={(next) => {
            setDefaultAgent(next)
            setDefaultModel('')
          }}
          ariaLabel={t('Default agent')}
          options={[
            { value: '', label: t('Automatic') },
            ...(defaultAgent && !agents.some((agent) => agent.id === defaultAgent)
              ? [{ value: defaultAgent, label: t('Unavailable agent') }]
              : []),
            ...agents.map((agent) => ({ value: agent.id, label: agent.label })),
          ]}
        />
      </label>
      {defaultAgent && (
        <label className={labelClass}>
          {t('Default model')}
          <AppSelect
            size="sm"
            className="min-w-0"
            value={defaultModel}
            onValueChange={(next) => setDefaultModel(next)}
            ariaLabel={t('Default model')}
            options={[
              { value: '', label: t('Automatic') },
              ...(defaultModel && !models.some((model) => model.value === defaultModel)
                ? [{ value: defaultModel, label: defaultModel }]
                : []),
              ...models.map((model) => ({ value: model.value, label: model.name })),
            ]}
          />
        </label>
      )}
      {repoSettings && (
        <div className="grid grid-cols-2 gap-2">
          <label className={labelClass}>
            {t('Default workspace')}
            <AppSelect
              size="sm"
              className="min-w-0"
              value={workspaceMode}
              onValueChange={(next) => setWorkspaceMode(next as typeof workspaceMode)}
              ariaLabel={t('Default workspace')}
              options={[
                { value: 'root', label: t('Current checkout') },
                { value: 'worktree', label: t('New worktree') },
              ]}
            />
          </label>
          <label className={labelClass}>
            {t('Worktree branch prefix')}
            <Input
              value={branchPrefix}
              maxLength={100}
              onChange={(event) => setBranchPrefix(event.target.value)}
            />
          </label>
        </div>
      )}
      <label className={labelClass}>
        {t('Automatically clean up settled worktrees after (days)')}
        <Input
          type="number"
          min={1}
          max={365}
          step={1}
          placeholder={t('Off')}
          value={cleanupDays}
          onChange={(event) => setCleanupDays(event.target.value)}
        />
        <span className={clsx(hintClass, 'font-normal')}>
          {t('Leave empty to disable. Only clean, merged, isolated managed worktrees are removed.')}
        </span>
      </label>
    </>
  )
}

export function ProjectMaintenance({ settings }: { settings: ProjectSettingsModel }) {
  const {
    teamId,
    project,
    repositoryFolders,
    setRepositoryFolders,
    repairPath,
    setRepairPath,
    actions,
    setActions,
    config,
    setConfig,
    busy,
    setBusy,
    mutate,
  } = settings

  return (
    <details className="group rounded-lg border border-line-control">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[12px] font-medium text-secondary hover:text-primary [&::-webkit-details-marker]:hidden">
        <Wrench className="size-3.5" />
        {t('Advanced')}
        <ChevronRight className="ml-auto size-3.5 transition-transform group-open:rotate-90" />
      </summary>
      <div className="grid gap-3 border-t border-line-control p-3">
        <ProjectRepositoriesEditor
          teamId={teamId}
          projectId={project.id}
          value={repositoryFolders}
          onChange={setRepositoryFolders}
        />
        <ProjectActionsEditor actions={actions} onChange={setActions} />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void previewProjectConfig(teamId, project.id)
              .then(setConfig, (error) => toast.error(atlasErrorInfo(error).message))
              .finally(() => setBusy(false))
          }}
        >
          {t('Preview repository configuration')}
        </Button>
        {config && (
          <div className="grid gap-1.5">
            <p className={hintClass}>
              {t('Review this snapshot before importing its settings and commands.')}
            </p>
            <pre className="max-h-40 overflow-auto rounded-lg bg-surface-sunken p-2 text-[11px]">
              {JSON.stringify(config.settings, null, 2)}
            </pre>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void mutate(() => importProjectConfig(teamId, project, config.sha256))}
            >
              {t('Import reviewed configuration')}
            </Button>
          </div>
        )}
        {repairPath === null ? (
          <Button
            size="sm"
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => setRepairPath(project.rootPath)}
          >
            {t('Repair folder')}
          </Button>
        ) : (
          <div className="grid gap-2 border-t border-line-control pt-3">
            <label className={labelClass}>
              {t('Folder path')}
              <Input value={repairPath} onChange={(event) => setRepairPath(event.target.value)} />
            </label>
            <p className={hintClass}>
              {t('Tasks keep their original checkout. Only an unused project can change folders.')}
            </p>
            <Button
              size="sm"
              type="button"
              disabled={busy || !/^(?:\/|[a-z]:[\\/])/i.test(repairPath)}
              onClick={() => void mutate(() => repairProject(teamId, project, repairPath))}
            >
              {t('Verify and repair')}
            </Button>
          </div>
        )}
      </div>
    </details>
  )
}
