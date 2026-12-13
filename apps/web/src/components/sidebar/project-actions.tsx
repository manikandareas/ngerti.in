import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import {
  Archive,
  ArchiveRestore,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  MoreHorizontal,
  Pin,
  PinOff,
  Settings2,
  Trash2,
  Wrench,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error.ts'
import { api } from '../../api'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../app/accountStorage.ts'
import { t } from '../../i18n'
import {
  cancelProjectProvision,
  patchProject,
  importProjectConfig,
  previewProjectConfig,
  provisionProject,
  registerProject,
  repairProject,
  unregisterProject,
} from '../../lib/projectRegistry'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { addProject, cloneFolderName, projectMatchesRuntime } from '../../lib/taskProjects'
import { workspaceDesktopBridge } from '../../workspace-oauth.ts'
import { ContextMenu } from '../ContextMenu'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'
import { Tooltip } from '../ui/tooltip'

import { ProjectActionsEditor } from './ProjectActionsEditor'
import { ProjectRepositoriesEditor } from './ProjectRepositoriesEditor'
import { opensRowMenu, rowMenuAnchor } from './row-menu'

import type { Project, ProjectOperationView, ProjectProvision } from '../../lib/projectRegistry'
import type { RuntimeInstance } from '../../types/runtime'
import type { ReactNode } from 'react'

const popupClass =
  't-dropdown flex max-h-[80vh] w-80 flex-col overflow-hidden rounded-xl border border-line-control bg-surface-raised shadow-xl outline-none'
const fieldClass =
  'h-8 w-full min-w-0 rounded-lg border border-line-control bg-surface px-2.5 text-[13px] font-normal text-primary outline-none placeholder:text-tertiary focus:border-line-active disabled:opacity-60'
const labelClass = 'grid gap-1.5 text-[12px] font-medium text-secondary'
const hintClass = 'text-[11px] leading-relaxed text-tertiary'
const sectionTitleClass = 'text-[11px] font-medium uppercase tracking-wide text-tertiary'

const optionRow =
  'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-state-hover disabled:opacity-50'
const optionIcon =
  'flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-secondary [&_svg]:size-4'

// Same as a Bot row's More button, so row actions look and answer alike.
const iconButton =
  'inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded text-tertiary outline-none hover:bg-[var(--sidebar-overlay-hover)] hover:text-main focus-visible:bg-[var(--sidebar-overlay-hover)] focus-visible:text-main'

export function RowButton({
  label,
  onPress,
  children,
}: {
  label: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    // A span, not a button: it can sit inside a sidebar row, which is a button itself.
    <span
      role="button"
      tabIndex={0}
      aria-label={label}
      title={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onPress()
      }}
      onKeyDown={(event) => {
        if (!opensRowMenu(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        onPress()
      }}
      className={iconButton}
    >
      {children}
    </span>
  )
}

/** Beside Tasks: open a folder on this computer, or clone a repository into one. */
export function AddProjectButton({ teamId }: { teamId: string }) {
  return <ProjectPicker key={teamId} teamId={teamId} />
}

function ProjectPicker({ teamId }: { teamId: string }) {
  const [open, setOpen] = useState(false)
  const [archived, setArchived] = useState<Project[]>([])
  const [cloning, setCloning] = useState(false)
  const [source, setSource] = useState('')
  const [pending, setPending] = useState<ProjectProvision | null>(null)
  const [busy, setBusy] = useState(false)
  const [operation, setOperation] = useState<ProjectOperationView | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const storageKey = `ngertiin.projectProvision.v1.${teamId}`
  const desktop = workspaceDesktopBridge()
  const nativePicker = desktop?.selectProjectFolders
  const localPicker =
    nativePicker ||
    (typeof window !== 'undefined' && window.api && 'selectLocalFolder' in window.api)
  const canClone = Boolean(nativePicker && desktop?.projectDeviceId)

  function toggleProjectPicker(next: boolean) {
    setOpen(next)
    if (!next) return
    try {
      const saved = JSON.parse(readAccountStorage(storageKey) ?? 'null') as ProjectProvision | null

      setPending(saved)
      if (saved?.mode === 'clone') {
        setSource(saved.source)
        setCloning(true)
      }
    } catch {
      setPending(null)
    }
    setArchived(
      queryClient
        .getQueryData<Project[]>(queryKeys.projects(teamId))
        ?.filter((project) => project.archivedAt) ?? [],
    )
  }
  if (!localPicker) return null

  const pickFolders = () => (nativePicker ? nativePicker() : api.selectLocalFolder())
  const projectDeviceId = async () =>
    (await desktop?.localRuntime?.('status'))?.deviceId ?? (await desktop?.projectDeviceId?.())

  const register = async (device: string, folder: string) => {
    await registerProject(teamId, device, folder)
    await queryClient.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
  }

  const clearPending = () => {
    setPending(null)
    setOperation(null)
    writeAccountStorage(storageKey, 'null')
  }

  const provision = async (input: ProjectProvision) => {
    const owner = accountScoped(teamId)

    setBusy(true)
    try {
      setPending(input)
      writeAccountStorage(storageKey, JSON.stringify(input))
      for (;;) {
        const result = await provisionProject(teamId, input)

        if (accountScoped(teamId) !== owner) return
        if (!('pending' in result)) break
        setOperation(result.operation)
        await new Promise((resolve) => setTimeout(resolve, 900))
        if (accountScoped(teamId) !== owner) return
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
      clearPending()
      setSource('')
      setCloning(false)
      setOpen(false)
    } catch (error) {
      const info = atlasErrorInfo(error)

      if (accountScoped(teamId) !== owner) return
      if (info.code === 'project_operation_cancelled') toast.success(t('Clone stopped'))
      else toast.error(info.message)
      if (
        [
          'project_operation_failed',
          'project_operation_cancelled',
          'validation_error',
          'project_folder_invalid',
          'project_folder_missing',
        ].includes(info.code ?? '')
      )
        clearPending()
    } finally {
      setBusy(false)
    }
  }

  const cancelClone = async () => {
    if (pending?.mode !== 'clone') return
    setCancelling(true)
    try {
      const result = await cancelProjectProvision(teamId, pending.operationId)

      setOperation(result)
      if (!busy) void provision(pending)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setCancelling(false)
    }
  }

  const add = () => {
    const owner = accountScoped(teamId)

    void pickFolders()
      .then(async (paths) => {
        if (!paths.length || accountScoped(teamId) !== owner) return
        const device = await projectDeviceId()

        if (accountScoped(teamId) !== owner) return
        for (const folder of paths) {
          if (device) await register(device, folder)
          else addProject(teamId, folder)
        }
      })
      .catch((error) => toast.error(atlasErrorInfo(error).message))
  }

  // The system picker chooses where the clone goes; the folder is named after the repository.
  const clone = async () => {
    const owner = accountScoped(teamId)
    const name = cloneFolderName(source)

    try {
      const [parent] = await pickFolders()

      if (!parent || !name || accountScoped(teamId) !== owner) return
      const deviceId = await projectDeviceId()

      if (!deviceId || accountScoped(teamId) !== owner) return
      await provision({
        operationId: crypto.randomUUID(),
        deviceId,
        mode: 'clone',
        source: source.trim(),
        rootPath: `${parent.replace(/[/\\]$/, '')}/${name}`,
      })
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    }
  }

  const restore = (project: Project) => {
    setBusy(true)
    void patchProject(teamId, project, { archived: false })
      .then(() => {
        setArchived((rows) => rows.filter((row) => row.id !== project.id))
        void queryClient.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
      })
      .catch((error) => toast.apiError(t('Could not restore project'), error))
      .finally(() => setBusy(false))
  }

  return (
    <span className="ml-auto">
      <Popover.Root open={open} onOpenChange={toggleProjectPicker}>
        <Tooltip
          content={t('Add a project folder')}
          trigger={<Popover.Trigger aria-label={t('Add project')} className={iconButton} />}
        >
          <FolderPlus className="h-3.5 w-3.5" strokeWidth={2} />
        </Tooltip>
        <Popover.Portal>
          <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-[1000]">
            <Popover.Popup
              className={(state) =>
                clsx(popupClass, '!w-72', state.open ? 'is-open' : 'is-closing')
              }
            >
              <header className="px-4 pb-2 pt-3.5">
                <Popover.Title className="text-[14px] font-semibold text-main">
                  {t('Add project')}
                </Popover.Title>
                <Popover.Description className={clsx(hintClass, 'mt-1 text-[12px]')}>
                  {t(
                    'Group related tasks in a local folder. New tasks in the project use that folder when running on this computer.',
                  )}
                </Popover.Description>
              </header>
              <div className="grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto p-1.5">
                <button
                  type="button"
                  className={optionRow}
                  disabled={busy}
                  onClick={() => {
                    setOpen(false)
                    add()
                  }}
                >
                  <span className={optionIcon}>
                    <FolderOpen />
                  </span>
                  <span className="grid min-w-0">
                    <span className="text-[13px] font-medium text-primary">{t('Open folder')}</span>
                    <span className={hintClass}>{t('Use a folder on this computer')}</span>
                  </span>
                </button>
                {canClone && (
                  <button
                    type="button"
                    className={optionRow}
                    aria-expanded={cloning}
                    onClick={() => setCloning((value) => !value)}
                  >
                    <span className={optionIcon}>
                      <GitBranch />
                    </span>
                    <span className="grid min-w-0">
                      <span className="text-[13px] font-medium text-primary">
                        {t('Clone repository')}
                      </span>
                      <span className={hintClass}>
                        {t('Copy a Git repository to this computer')}
                      </span>
                    </span>
                  </button>
                )}
                {canClone && cloning && (
                  <form
                    className="grid gap-2 px-2 pb-2 pt-1"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void clone()
                    }}
                  >
                    <input
                      aria-label={t('Repository URL')}
                      autoFocus
                      className={fieldClass}
                      value={source}
                      disabled={busy || Boolean(pending)}
                      onChange={(event) => setSource(event.target.value)}
                      placeholder="https://github.com/owner/repo.git"
                    />
                    {pending && operation && (
                      <div role="status" className="grid gap-1.5 text-[12px] text-secondary">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {operation.cancelRequestedAt
                              ? t('Stopping clone…')
                              : operation.hostState === 'unknown'
                                ? t('Waiting to confirm clone…')
                                : operation.progress?.phase
                                  ? t(operation.progress.phase)
                                  : t('Cloning repository…')}
                          </span>
                          {operation.progress?.percent !== undefined && (
                            <span className="tabular-nums text-tertiary">
                              {operation.progress.percent}%
                            </span>
                          )}
                        </div>
                        {operation.progress?.percent !== undefined &&
                          !operation.cancelRequestedAt && (
                            <progress
                              aria-label={t('Clone phase progress')}
                              className="h-1 w-full appearance-none overflow-hidden rounded-full bg-surface-sunken [&::-webkit-progress-bar]:bg-surface-sunken [&::-webkit-progress-value]:bg-action-primary [&::-moz-progress-bar]:bg-action-primary"
                              max={100}
                              value={operation.progress.percent}
                            />
                          )}
                      </div>
                    )}
                    {pending ? (
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="flex-1"
                          disabled={
                            cancelling ||
                            (busy && !operation) ||
                            Boolean(operation?.cancelRequestedAt)
                          }
                          onClick={() => void cancelClone()}
                        >
                          {cancelling || operation?.cancelRequestedAt
                            ? t('Stop requested')
                            : t('Stop clone')}
                        </Button>
                        {!busy && (
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            onClick={() => void provision(pending)}
                          >
                            {t('Check operation')}
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Button
                        type="submit"
                        size="sm"
                        className="w-full"
                        disabled={busy || !cloneFolderName(source)}
                      >
                        {busy ? t('Working…') : t('Choose location and clone')}
                      </Button>
                    )}
                    {pending && !busy && (
                      <p className={hintClass}>
                        {t(
                          'Check the previous operation before cloning again. If it cannot be confirmed, inspect the destination on the computer.',
                        )}{' '}
                        <button
                          type="button"
                          className="underline hover:text-secondary"
                          onClick={clearPending}
                        >
                          {t('Start over')}
                        </button>
                      </p>
                    )}
                  </form>
                )}
              </div>
              {archived.length > 0 && (
                <div className="grid gap-0.5 border-t border-line-control p-1.5">
                  <div className={clsx(sectionTitleClass, 'px-2 py-1')}>
                    {t('Archived projects')}
                  </div>
                  {archived.map((project) => (
                    <div
                      key={project.id}
                      className="flex h-8 items-center gap-2 rounded-lg px-2 hover:bg-state-hover"
                    >
                      <Archive className="size-3.5 shrink-0 text-tertiary" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-secondary">
                        {project.name}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[12px]"
                        disabled={busy}
                        onClick={() => restore(project)}
                      >
                        {t('Restore')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </span>
  )
}

/** Project metadata is updated with a revision check, so another client cannot be overwritten. */
export function ProjectSettingsButton({
  teamId,
  project,
}: {
  teamId: string
  project: Project
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(project.name)
  const [icon, setIcon] = useState(project.icon ?? '')
  const [defaultAgent, setDefaultAgent] = useState(project.settings.defaultRuntimeId ?? '')
  const [defaultModel, setDefaultModel] = useState(project.settings.defaultModel ?? '')
  const [workspaceMode, setWorkspaceMode] = useState(project.settings.workspaceMode ?? 'root')
  const [cleanupDays, setCleanupDays] = useState(project.settings.cleanupDays?.toString() ?? '')
  const [branchPrefix, setBranchPrefix] = useState(project.settings.branchPrefix ?? 'ngertiin/')
  const [repositoryFolders, setRepositoryFolders] = useState(
    (project.settings.repositoryFolders ?? []).join('\n'),
  )
  const [repairPath, setRepairPath] = useState<string | null>(null)
  const [actions, setActions] = useState(project.settings.actions ?? [])
  const [config, setConfig] = useState<Awaited<ReturnType<typeof previewProjectConfig>> | null>(
    null,
  )

  const [agents, setAgents] = useState<RuntimeInstance[]>([])
  const [modelCatalog, setModelCatalog] = useState<{
    teamId: string
    agent: string
    models: { value: string; name: string }[]
  }>()
  const models = modelCatalog?.teamId === teamId && modelCatalog.agent === defaultAgent ? modelCatalog.models : []

  useEffect(() => {
    if (!open) return
    let live = true

    void api
      .atlasListRuntimeInstances(teamId)
      .then((rows) => {
        if (live)
          setAgents(
            rows.filter((row) => row.kind === 'local' && projectMatchesRuntime(project, row)),
          )
      })
      .catch(() => {})

    return () => {
      live = false
    }
  }, [open, teamId, project])
  useEffect(() => {
    if (!open || !defaultAgent) return
    let live = true

    void api
      .atlasGetRuntimeModelConfig(teamId, defaultAgent, {})
      .then((config) => {
        if (live) setModelCatalog({
          teamId, agent: defaultAgent,
          models: config.options.find((option) => option.kind === 'model')?.options ?? [],
        })
      })
      .catch(() => {})

    return () => {
      live = false
    }
  }, [open, teamId, defaultAgent])
  const [busy, setBusy] = useState(false)
  const mutate = async (operation: () => Promise<Project>) => {
    setBusy(true)
    try {
      await operation()
      setOpen(false)
    } catch (error) {
      toast.error(atlasErrorInfo(error).message)
    } finally {
      setBusy(false)
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects(teamId) })
    }
  }
  const save = (changes: Parameters<typeof patchProject>[2]) =>
    mutate(() => patchProject(teamId, project, changes))
  const formId = `project-settings-${project.id}`
  const anchor = useRef<HTMLSpanElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const openMenu = (button: HTMLElement) => {
    const { clientX, clientY } = rowMenuAnchor(button.getBoundingClientRect())

    setMenu({ x: clientX, y: clientY })
  }
  const openSettings = () => {
    setName(project.name)
    setIcon(project.icon ?? '')
    setDefaultAgent(project.settings.defaultRuntimeId ?? '')
    setDefaultModel(project.settings.defaultModel ?? '')
    setWorkspaceMode(project.settings.workspaceMode ?? 'root')
    setBranchPrefix(project.settings.branchPrefix ?? 'ngertiin/')
    setCleanupDays(project.settings.cleanupDays?.toString() ?? '')
    setRepairPath(null)
    setActions(project.settings.actions ?? [])
    setRepositoryFolders((project.settings.repositoryFolders ?? []).join('\n'))
    setConfig(null)
    setOpen(true)
  }
  const repoSettings = project.repositoryRoot === project.rootPath || repositoryFolders.trim()

  return (
    <>
      <span
        ref={anchor}
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        // Kept expanded while settings are open, so the row keeps its anchor in view.
        aria-expanded={Boolean(menu) || open}
        aria-label={t('Project settings')}
        title={t('More actions')}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          openMenu(event.currentTarget)
        }}
        onKeyDown={(event) => {
          if (!opensRowMenu(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          openMenu(event.currentTarget)
        }}
        className={iconButton}
      >
        <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.8} />
      </span>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            {
              key: 'pin',
              label: project.pinnedAt ? t('Unpin project') : t('Pin project'),
              icon: project.pinnedAt ? PinOff : Pin,
              onSelect: () => save({ pinned: !project.pinnedAt }),
            },
            {
              key: 'archive',
              label: project.archivedAt ? t('Restore project') : t('Archive project'),
              icon: project.archivedAt ? ArchiveRestore : Archive,
              onSelect: () => save({ archived: !project.archivedAt }),
            },
            { key: 'settings', label: t('Project settings'), icon: Settings2, onSelect: openSettings },
            { key: 'separator', separator: true },
            {
              key: 'remove',
              label: t('Remove project'),
              icon: Trash2,
              destructive: true,
              confirm: t(
                'Removing a project keeps its tasks and files. Open the folder again to restore it.',
              ),
              onSelect: () => mutate(() => unregisterProject(teamId, project)),
            },
          ]}
        />
      )}
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Portal>
          <Popover.Positioner
            anchor={anchor}
            side="right"
            align="start"
            sideOffset={8}
            className="z-[1000]"
          >
            <Popover.Popup className={popupClass}>
            <header className="flex items-center gap-2.5 border-b border-line-control px-4 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-[15px]">
                {project.icon || <Folder className="size-4 text-tertiary" />}
              </span>
              <div className="min-w-0">
                <Popover.Title className="truncate text-[14px] font-semibold text-main">
                  {project.name}
                </Popover.Title>
                <div
                  className="truncate font-mono text-[11px] text-tertiary"
                  title={project.rootPath}
                >
                  {project.rootPath}
                </div>
              </div>
            </header>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <form
                  id={formId}
                  className="grid gap-3 p-4"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void save({
                      name,
                      icon: icon.trim() || null,
                      settings: {
                        ...project.settings,
                        defaultRuntimeId: defaultAgent || undefined,
                        defaultModel: defaultAgent && defaultModel ? defaultModel : undefined,
                        workspaceMode: repoSettings ? workspaceMode : 'root',
                        branchPrefix,
                        cleanupDays: cleanupDays ? Number(cleanupDays) : null,
                        actions,
                        repositoryFolders: repositoryFolders
                          .split('\n')
                          .map((path) => path.trim())
                          .filter(Boolean),
                      },
                    })
                  }}
                >
                  <div className="grid grid-cols-[3.5rem_1fr] gap-2">
                    <label className={labelClass}>
                      {t('Icon')}
                      <input
                        className={clsx(fieldClass, 'text-center')}
                        value={icon}
                        onChange={(event) => setIcon(event.target.value)}
                        maxLength={32}
                        placeholder="📁"
                      />
                    </label>
                    <label className={labelClass}>
                      {t('Name')}
                      <input
                        className={fieldClass}
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={200}
                        required
                      />
                    </label>
                  </div>
                  <label className={labelClass}>
                    {t('Default agent')}
                    <select
                      className={fieldClass}
                      value={defaultAgent}
                      onChange={(event) => {
                        setDefaultAgent(event.target.value)
                        setDefaultModel('')
                      }}
                    >
                      <option value="">{t('Automatic')}</option>
                      {defaultAgent && !agents.some((agent) => agent.id === defaultAgent) && (
                        <option value={defaultAgent}>{t('Unavailable agent')}</option>
                      )}
                      {agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {defaultAgent && (
                    <label className={labelClass}>
                      {t('Default model')}
                      <select
                        className={fieldClass}
                        value={defaultModel}
                        onChange={(event) => setDefaultModel(event.target.value)}
                      >
                        <option value="">{t('Automatic')}</option>
                        {defaultModel && !models.some((model) => model.value === defaultModel) && (
                          <option value={defaultModel}>{defaultModel}</option>
                        )}
                        {models.map((model) => (
                          <option key={model.value} value={model.value}>
                            {model.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {repoSettings && (
                    <div className="grid grid-cols-2 gap-2">
                      <label className={labelClass}>
                        {t('Default workspace')}
                        <select
                          className={fieldClass}
                          value={workspaceMode}
                          onChange={(event) =>
                            setWorkspaceMode(event.target.value as typeof workspaceMode)
                          }
                        >
                          <option value="root">{t('Current checkout')}</option>
                          <option value="worktree">{t('New worktree')}</option>
                        </select>
                      </label>
                      <label className={labelClass}>
                        {t('Worktree branch prefix')}
                        <input
                          className={fieldClass}
                          value={branchPrefix}
                          maxLength={100}
                          onChange={(event) => setBranchPrefix(event.target.value)}
                        />
                      </label>
                    </div>
                  )}
                  <label className={labelClass}>
                    {t('Automatically clean up settled worktrees after (days)')}
                    <input
                      type="number"
                      min={1}
                      max={365}
                      step={1}
                      className={fieldClass}
                      placeholder={t('Off')}
                      value={cleanupDays}
                      onChange={(event) => setCleanupDays(event.target.value)}
                    />
                    <span className={clsx(hintClass, 'font-normal')}>
                      {t(
                        'Leave empty to disable. Only clean, merged, isolated managed worktrees are removed.',
                      )}
                    </span>
                  </label>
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
                            onClick={() =>
                              void mutate(() => importProjectConfig(teamId, project, config.sha256))
                            }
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
                            <input
                              className={fieldClass}
                              value={repairPath}
                              onChange={(event) => setRepairPath(event.target.value)}
                            />
                          </label>
                          <p className={hintClass}>
                            {t(
                              'Tasks keep their original checkout. Only an unused project can change folders.',
                            )}
                          </p>
                          <Button
                            size="sm"
                            type="button"
                            disabled={busy || !repairPath.startsWith('/')}
                            onClick={() =>
                              void mutate(() => repairProject(teamId, project, repairPath))
                            }
                          >
                            {t('Verify and repair')}
                          </Button>
                        </div>
                      )}
                    </div>
                  </details>
                </form>
              </div>
              <footer className="flex justify-end gap-2 border-t border-line-control px-4 py-3">
                <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
                  {t('Cancel')}
                </Button>
                <Button
                  size="sm"
                  type="submit"
                  form={formId}
                  disabled={
                    busy ||
                    !name.trim() ||
                    actions.some((action) => !action.name.trim() || !action.command.trim())
                  }
                >
                  {t('Save')}
                </Button>
              </footer>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </>
  )
}
