import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { saveWorkspaceFile, workspaceQueryKey } from '../../../lib/projectWorkspace'
import { toast } from '../../ui/toast'
import type { WorkspaceFile, WorkspaceBinding } from '../../../lib/projectWorkspace'

export function useWorkspaceFileEdit({
  teamId,
  sessionId,
  path,
  binding,
  file,
  initialPending,
  initialText,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path: string
  file?: WorkspaceFile
  initialPending?: string
  initialText?: string
}) {
  const client = useQueryClient()
  const [revision, setRevision] = useState(file?.revision ?? null)
  const [savedText, setSavedText] = useState(file?.text ?? '')
  const [text, setText] = useState(initialText ?? file?.text ?? '')
  const [pending, setPending] = useState<string | null>(initialPending ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = text !== savedText || revision === null
  const refresh = async (load: () => Promise<WorkspaceFile | undefined>) => {
    if (pending || busy) return
    setBusy(true)
    try {
      const next = await load()

      if (!next || next.binary) {
        setError(t('Could not reload the text file. Your changes are still here.'))

        return
      }
      setRevision(next.revision)
      setText(next.text ?? '')
      setSavedText(next.text ?? '')
      setError('')
    } catch (error) {
      setError(atlasErrorInfo(error).message)
    } finally {
      setBusy(false)
    }
  }
  const save = async () => {
    const operationId = pending ?? crypto.randomUUID()

    setPending(operationId)
    setBusy(true)
    setError('')
    try {
      const result = await saveWorkspaceFile(teamId, sessionId, {
        operationId,
        path,
        text,
        expectedRevision: revision,
        expectedWorkspace: binding,
      })

      setRevision(result.revision)
      setSavedText(text)
      setPending(null)
      toast.success(t('File saved'))
    } catch (error) {
      const info = atlasErrorInfo(error)

      setError(info.message)
      if (
        [
          'project_file_changed',
          'project_workspace_changed',
          'project_file_forbidden',
          'project_file_type',
          'project_file_too_large',
          'project_file_missing',
          'project_checkout_busy',
          'task_busy',
          'validation_error',
          'project_operation_failed',
        ].includes(info.code ?? '')
      )
        setPending(null)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
    }
  }

  return {
    revision,
    refresh,
    savedText,
    text,
    setText,
    pending,
    busy,
    error,
    dirty,
    save,
  }
}
