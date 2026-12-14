import { useEffect, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error.ts'
import { api } from '../../api'
import { patchProject } from '../../lib/projectRegistry'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { projectMatchesRuntime } from '../../lib/taskProjects'
import { toast } from '../ui/toast'

import { rowMenuAnchor } from './row-menu'

import type { Project, previewProjectConfig } from '../../lib/projectRegistry'
import type { RuntimeInstance } from '../../types/runtime'

export function useProjectSettings({ teamId, project }: { teamId: string; project: Project }) {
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
  const models =
    modelCatalog?.teamId === teamId && modelCatalog.agent === defaultAgent
      ? modelCatalog.models
      : []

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
        if (live)
          setModelCatalog({
            teamId,
            agent: defaultAgent,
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
  const anchor = useRef<HTMLButtonElement>(null)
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

  return {
    teamId,
    project,
    open,
    setOpen,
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
    repositoryFolders,
    setRepositoryFolders,
    repairPath,
    setRepairPath,
    actions,
    setActions,
    config,
    setConfig,
    agents,
    models,
    busy,
    setBusy,
    mutate,
    save,
    formId,
    anchor,
    menu,
    setMenu,
    openMenu,
    openSettings,
    repoSettings,
  }
}

export type ProjectSettingsModel = ReturnType<typeof useProjectSettings>
