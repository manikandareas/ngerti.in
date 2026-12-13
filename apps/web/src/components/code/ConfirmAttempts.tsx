import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { showComparison } from '../../app/workspace/code/workMode'
import { t } from '../../i18n'
import {
  comparisonBase,
  createAttempts,
  comparisonKey,
  startAttempt,
} from '../../lib/projectAttempts'
import { queryKeys } from '../../lib/query/keys'
import { Modal } from '../Modal'
import { Button } from '../ui/button'
import type { Comparison } from '../../lib/projectAttempts'
import { account, matches } from './modelChoices'
import type { ComparisonProps } from './modelChoices'

export function ConfirmAttempts({
  teamId,
  options,
  project,
  draft,
  prompt,
  permissionMode,
  credentialAccess,
  close,
}: ComparisonProps &
  Pick<Comparison, 'prompt' | 'permissionMode' | 'credentialAccess'> & { close: () => void }) {
  const client = useQueryClient()
  const pane = usePaneId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const choices = draft.models ?? []
  const request = { selection: draft.selection, projectRevision: project.revision }
  const base = useQuery({
    queryKey: [...comparisonKey(teamId, project.id), 'base', request],
    queryFn: () => comparisonBase(teamId, project.id, request),
    retry: false,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const agents = choices.map((choice) =>
    options.find(
      (agent) =>
        matches(choice, agent) && agent.status === 'active' && !agent.starting && !agent.notReady,
    ),
  )
  const ready =
    !base.isFetching &&
    base.isSuccess &&
    base.isFetchedAfterMount &&
    choices.length >= 2 &&
    agents.every(Boolean)
  const launch = async () => {
    if (!base.data || pending || !ready) return
    setPending(true)
    setError('')
    try {
      const group = await createAttempts(teamId, project.id, {
        ...request,
        operationId: draft.id,
        prompt,
        choices,
        bases: base.data,
        permissionMode,
        credentialAccess,
      })
      const starts = group.children
        .filter((child) => child.retryable && child.state === 'ready')
        .map((child) => startAttempt(teamId, project.id, group.id, child.sessionId))

      void Promise.allSettled(starts).then(() => {
        void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        void client.invalidateQueries({ queryKey: comparisonKey(teamId, project.id) })
      })
      showComparison(teamId, pane, draft.id, group.id)
      close()
    } catch (reason) {
      setError(atlasErrorInfo(reason).message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal
      open
      title={t('Start parallel tasks?')}
      width={540}
      onClose={() => {
        if (!pending) close()
      }}
    >
      <div className="grid min-w-0 grid-cols-1 gap-3 p-4 text-sm text-secondary">
        <strong className="text-main">
          {project.name} · {choices.length} {t('tasks')} · {choices.length}{' '}
          {t('isolated worktrees')}
        </strong>
        <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-state-selected p-2">
          {prompt}
        </p>
        {base.isLoading
          ? t('Verifying base commits…')
          : base.data?.map((row) => (
              <code className="break-all text-xs" key={row.repository ?? ''}>
                {row.repository ?? t('Base')} @ {row.commit}
              </code>
            ))}
        {choices.map((row, i) => (
          <div className="grid gap-1" key={i}>
            <b className="break-all text-main">{row.initialSessionConfig.model}</b>
            <span className="text-xs">
              {agents[i] ? account(agents[i]!) : t('Connection unavailable')}
            </span>
          </div>
        ))}
        <p>
          {t(
            'Each task uses its own model quota and may incur separate charges. Total cost is unknown. Only committed files are copied.',
          )}
        </p>
        <p>
          {t('Permissions')} · {permissionMode === 'bypass' ? t('Full access') : t('Auto mode')}
        </p>
        {project.settings.actions
          ?.filter((action) => action.runOnSetup)
          .map((action) => (
            <p key={action.id}>
              {t('Setup per worktree')} · {action.name}
            </p>
          ))}
        {(error || base.isError) && (
          <p role="alert" className="text-status-danger">
            {error || atlasErrorInfo(base.error).message}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-1">
          <Button size="sm" variant="ghost" disabled={pending} onClick={close}>
            {t('Cancel')}
          </Button>
          {base.isError ? (
            <Button variant="secondary" size="sm" onClick={() => void base.refetch()}>
              {t('Retry')}
            </Button>
          ) : (
            <Button size="sm" disabled={!ready || pending} onClick={() => void launch()}>
              {t('Start tasks')} · {choices.length}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
