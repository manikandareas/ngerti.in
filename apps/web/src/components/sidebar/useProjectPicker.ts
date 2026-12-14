import { useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error.ts'
import { api } from '../../api'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../app/accountStorage.ts'
import { t } from '../../i18n'
import {
  cancelProjectProvision,
  patchProject,
  provisionProject,
  registerProject,
} from '../../lib/projectRegistry'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { addProject, cloneFolderName } from '../../lib/taskProjects'
import { workspaceDesktopBridge } from '../../workspace-oauth.ts'
import { toast } from '../ui/toast'
import type { Project, ProjectOperationView, ProjectProvision } from '../../lib/projectRegistry'

export function useProjectPicker({ teamId }: { teamId: string }) {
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

  return {
    open,
    setOpen,
    archived,
    cloning,
    setCloning,
    source,
    setSource,
    pending,
    busy,
    operation,
    cancelling,
    canClone,
    toggleProjectPicker,
    clearPending,
    provision,
    cancelClone,
    add,
    clone,
    restore,
  }
}
