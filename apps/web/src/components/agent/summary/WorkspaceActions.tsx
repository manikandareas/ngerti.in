import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../../i18n'
import { getProject } from '../../../lib/projectRegistry'
import { runWorkspaceAction, workspaceQueryKey } from '../../../lib/projectWorkspace'
import { atlasErrorInfo } from '../../../../electron/atlas/error.ts'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

export function WorkspaceActions({
  teamId,
  sessionId,
  binding,
  projectId,
  repository,
  onTerminal,
}: {
  teamId: string
  sessionId: string
  binding: import('../../../lib/projectWorkspace').WorkspaceBinding
  projectId: string
  repository?: string
  onTerminal: (actionId: string) => void
}) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['project-action-settings', teamId, projectId],
    queryFn: () => getProject(teamId, projectId),
    retry: false,
    staleTime: 3_000,
  })
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ actionId: string; operationId: string } | null>(null)
  const [output, setOutput] = useState<Awaited<ReturnType<typeof runWorkspaceAction>> | null>(null)
  const run = async (actionId: string, operationId: string = crypto.randomUUID()) => {
    setBusy(true)
    setPending({ actionId, operationId })
    setOutput(null)
    try {
      const result = await runWorkspaceAction(
        teamId,
        sessionId,
        actionId,
        operationId,
        repository,
        binding,
      )
      setOutput(result)
      setPending(null)
    } catch (error) {
      const info = atlasErrorInfo(error)
      toast.error(info.message)
      if (
        [
          'project_checkout_busy',
          'task_busy',
          'project_action_missing',
          'validation_error',
        ].includes(info.code ?? '')
      )
        setPending(null)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
    }
  }
  if (query.isPending) return <p className="text-xs text-secondary">{t('Loading actions…')}</p>
  if (query.isError)
    return <p className="text-xs text-secondary">{atlasErrorInfo(query.error).message}</p>
  const actions = query.data.settings.actions ?? []
  return (
    <div className="grid gap-2 text-xs">
      {!actions.length && (
        <p className="text-secondary">{t('Configure trusted commands in Project settings.')}</p>
      )}
      {actions.map((action) => (
        <div key={action.id} className="grid gap-1 border-b border-line-control pb-2">
          <span className="font-medium text-main">{action.name}</span>
          <code className="break-all text-tertiary">{action.command}</code>
          <div className="flex gap-1">
            <Button
              size="sm"
              className="flex-1"
              disabled={busy || Boolean(pending)}
              onClick={() => void run(action.id)}
            >
              {t('Run action')}
            </Button>
            <Button
              size="sm"
              className="flex-1"
              disabled={busy || Boolean(pending)}
              onClick={() => onTerminal(action.id)}
            >
              {t('Run in terminal')}
            </Button>
          </div>
        </div>
      ))}
      {pending && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void run(pending.actionId, pending.operationId)}
        >
          {busy ? t('Running action…') : t('Check action receipt')}
        </Button>
      )}
      {output && (
        <div className="grid gap-1">
          <p className="font-medium text-secondary">
            {output.status === 'succeeded' ? t('Action completed') : t('Action failed')} ·{' '}
            {t('Exit code')} {output.exitCode}
          </p>
          {output.output && (
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded border border-line-control p-2 font-mono">
              {output.output}
            </pre>
          )}
          {output.truncated && <p className="text-tertiary">{t('Output is truncated')}</p>}
        </div>
      )}
    </div>
  )
}
