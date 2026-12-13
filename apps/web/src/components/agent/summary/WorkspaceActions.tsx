import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../../i18n'
import { getProject } from '../../../lib/projectRegistry'
import { runWorkspaceAction, workspaceQueryKey } from '../../../lib/projectWorkspace'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { Kbd } from '../../ui/kbd'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

export function WorkspaceActions({
  teamId,
  sessionId,
  binding,
  projectId,
  repository,
  onTerminal,
  processes,
}: {
  teamId: string
  sessionId: string
  binding: import('../../../lib/projectWorkspace').WorkspaceBinding
  projectId: string
  repository?: string
  onTerminal?: (actionId: string, name: string, revision: number) => void
  processes?: {
    list: { id: string; actionId?: string; state?: string; repository?: string; exit?: number }[]
    show: (id: string) => void
    stop: (id: string) => void
  }
}) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['project-action-settings', teamId, projectId],
    queryFn: () => getProject(teamId, projectId),
    retry: false,
    staleTime: 3_000,
  })
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{
    actionId: string
    operationId: string
    revision: number
  } | null>(null)
  const [output, setOutput] = useState<Awaited<ReturnType<typeof runWorkspaceAction>> | null>(null)
  const run = async (
    actionId: string,
    operationId: string = crypto.randomUUID(),
    revision = query.data?.revision,
  ) => {
    if (!revision) return
    setBusy(true)
    setPending({ actionId, operationId, revision })
    setOutput(null)
    try {
      const result = await runWorkspaceAction(
        teamId,
        sessionId,
        actionId,
        operationId,
        repository,
        binding,
        revision,
      )

      setOutput(result)
      setPending(null)
    } catch (error) {
      const info = atlasErrorInfo(error)

      if (info.code === 'project_config_changed') void query.refetch()
      toast.error(info.message)
      if (
        [
          'project_checkout_busy',
          'task_busy',
          'project_config_changed',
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
  const revision = query.data.revision
  const current = (actionId: string) =>
    processes?.list.find(
      (row) =>
        row.actionId === actionId &&
        row.repository === repository &&
        row.exit === undefined &&
        row.state !== 'expired',
    )
  const launch = (action: (typeof actions)[number]) => {
    if (busy || pending) return
    const running = current(action.id)

    if (running) processes?.show(running.id)
    else onTerminal?.(action.id, action.name, revision)
  }

  return (
    <div
      className="grid gap-2 text-xs"
      onKeyDown={(event) => {
        if (
          !processes ||
          !onTerminal ||
          !event.altKey ||
          event.shiftKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.repeat ||
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229 ||
          !/^Digit[1-9]$/.test(event.code)
        )
          return
        const action = actions[Number(event.code.slice(-1)) - 1]

        if (!action) return
        event.preventDefault()
        event.stopPropagation()
        launch(action)
      }}
    >
      {!actions.length && (
        <p className="text-secondary">{t('Configure trusted commands in Project settings.')}</p>
      )}
      {actions.map((action, index) => {
        const running = current(action.id)

        return (
          <div key={action.id} className="grid gap-1 border-b border-line-control pb-2">
            <span className="font-medium text-main">{action.name}</span>
            <span className="break-all text-tertiary">
              {binding.path}
              {repository && repository !== '.' ? '/' + repository : ''}
            </span>
            <code className="break-all text-secondary">{action.command}</code>
            <div className="flex flex-wrap gap-1">
              <Button
                size="sm"
                className="flex-1"
                disabled={busy || Boolean(pending) || !!running}
                onClick={() => void run(action.id)}
              >
                {t('Run action')}
              </Button>
              {running && processes ? (
                <>
                  <Button size="sm" onClick={() => processes.show(running.id)}>
                    {t('Show terminal')}
                  </Button>
                  <Button size="sm" onClick={() => processes.stop(running.id)}>
                    {t('Stop')}
                  </Button>
                </>
              ) : (
                onTerminal && (
                  <Button
                    size="sm"
                    className="flex-1 gap-1"
                    disabled={busy || !!pending}
                    onClick={() => launch(action)}
                  >
                    {t('Run in terminal')}
                    {processes && index < 9 && <Kbd combo={'alt+' + String(index + 1)} />}
                  </Button>
                )
              )}
            </div>
          </div>
        )
      })}
      {pending && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void run(pending.actionId, pending.operationId, pending.revision)}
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
