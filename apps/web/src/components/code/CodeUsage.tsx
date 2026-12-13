import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../lib/query/keys'
import { useAgentSessions } from '../sidebar/agentSessions'
import { RefreshCw } from './icons'
import { useCodeHost } from '../../app/workspace/code/CodeContext'
import { AGENT_PROVIDER } from '../../types/runtime'
import { t } from '../../i18n'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { toast } from '../ui/toast'
import { numeric, health, cost } from './useCodeStatus'
import type { CodeStatusQuery, UsageScope } from './useCodeStatus'
import { CodeQuota } from './CodeQuota'

function Metric({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-0.5">
      <dt>{name}</dt>
      <dd className="min-w-0 break-words text-right font-medium tabular-nums text-main">{value}</dd>
    </div>
  )
}
const section = 'grid min-w-0 grid-cols-1 gap-2 border-t border-line-control py-3'
const heading = 'font-medium text-[13px] text-main'

export function CodeUsage(
  props: UsageScope & {
    query: CodeStatusQuery
    active: boolean
    project?: string
    computer: string
    attach: (text: string) => void
    refresh: () => void
  },
) {
  const { active, teamId, task, sessionId, project, computer, attach, refresh } = props
  const client = useQueryClient()
  const sessions = useAgentSessions(teamId, false)
  const bot =
    task.projectBot && sessions.data?.find((row) => row.sessionId === task.projectBot?.sessionId)
  const code = useCodeHost()
  const { query } = props
  const status = query.isSuccess && query.data.revision === 1 ? query.data : undefined
  const runtimeId =
    status?.billing === 'agent' && task.runtimeId === status.runtimeId
      ? status.runtimeId
      : undefined
  const usage = status?.usage
  const partial = usage?.providers.some((row) => row.costUsd == null)
  const { contextWindow, host, pick } = status ?? {}
  const compact = task.runtimeState?.commands?.some((item) => item.name === 'compact')
  const canCompact =
    compact && active && !task.readOnly && !task.activeRun && !task.archivedAt && host?.exec
  const retry = () => {
    if (runtimeId) void client.invalidateQueries({ queryKey: queryKeys.runtimeQuotas(teamId) })
    void query.refetch()
    refresh()
  }

  if (!task.isOwner) return <p>{t('Only the task owner can inspect its usage and connection.')}</p>

  return (
    <div className="grid min-w-0 grid-cols-1 gap-1 text-xs leading-relaxed">
      <div className="flex items-center justify-between gap-3 pb-1">
        <h2 className="font-medium text-sm text-main">{t('Usage and health')}</h2>
        <IconButton
          size="sm"
          icon={<RefreshCw />}
          label={t('Refresh status')}
          disabled={query.isFetching}
          onClick={retry}
        />
      </div>
      {!status || !host || !pick ? (
        <p role="status">
          {query.isPending
            ? t('Checking…')
            : query.isError
              ? t('Cannot verify this task. Check access and reopen the current checkout.')
              : t('Update the app and server to inspect this session.')}
        </p>
      ) : (
        <>
          <dl className="mb-2">
            {task.projectBot && (
              <Metric name={t('Permissions from')} value={bot?.title ?? t('Managing bot')} />
            )}
            {project && <Metric name={t('Project')} value={project} />}
            <Metric
              name={t('Runtime')}
              value={
                task.runtimeLabel ??
                (task.agentRuntime && AGENT_PROVIDER[task.agentRuntime]?.label) ??
                t('Unknown')
              }
            />
            <Metric
              name={t('Connection')}
              value={
                status.billing === 'provider'
                  ? status.inherited
                    ? t('API key from parent')
                    : t('Selected API key')
                  : t('Runtime connection')
              }
            />
            <Metric name={t('Model')} value={pick.model ?? t('Runtime default')} />
            {pick.effort && <Metric name={t('Reasoning')} value={pick.effort} />}
            {pick.fast && <Metric name={t('Fast mode')} value={pick.fast} />}
          </dl>
          <section className={section}>
            <h3 className={heading}>{t('Context window')}</h3>
            {contextWindow ? (
              <>
                <progress
                  className="w-full"
                  max={contextWindow.size}
                  value={contextWindow.used}
                  aria-label={t('Context used')}
                />
                <p className="tabular-nums">
                  {numeric(contextWindow.used)} / {numeric(contextWindow.size)} {t('tokens')} ·{' '}
                  {new Date(contextWindow.at).toLocaleString()}
                </p>
              </>
            ) : (
              <p>{t('The runtime has not reported its context size.')}</p>
            )}
            {compact ? (
              <div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!canCompact}
                  onClick={() => {
                    const editor = code?.editor?.current

                    if (
                      !editor ||
                      editor.sessionId !== sessionId ||
                      editor.element.textContent?.trim() ||
                      editor.element.querySelector('[contenteditable=false]')
                    ) {
                      toast.info(t('Save or stash the current draft before inserting a command.'))

                      return
                    }
                    attach('/compact')
                  }}
                >
                  {t('Insert /compact in draft')}
                </Button>
              </div>
            ) : (
              <p className="text-tertiary">
                {t('Manual compaction is unavailable for this session.')}
              </p>
            )}
          </section>
          <section className={section}>
            <h3 className={heading}>{t('Reported in this task')}</h3>
            {usage?.recordCount ? (
              <>
                <dl>
                  <Metric name={t('Total tokens')} value={numeric(usage.totalTokens)} />
                  <Metric name={t('Input')} value={numeric(usage.inputTokens)} />
                  {usage.cachedInputTokens !== undefined && (
                    <Metric name={t('Cached input')} value={numeric(usage.cachedInputTokens)} />
                  )}
                  {usage.cacheWriteTokens !== undefined && (
                    <Metric name={t('Cache writes')} value={numeric(usage.cacheWriteTokens)} />
                  )}
                  <Metric name={t('Output')} value={numeric(usage.outputTokens)} />
                  {usage.reasoningTokens !== undefined && (
                    <Metric name={t('Reasoning')} value={numeric(usage.reasoningTokens)} />
                  )}
                  <Metric name={t('Model calls')} value={numeric(usage.modelCallCount)} />
                  <Metric name={t('Tool calls')} value={numeric(usage.toolCallCount)} />
                  <Metric
                    name={
                      partial && usage.costUsd !== undefined
                        ? t('Partial estimate')
                        : t('Estimated cost')
                    }
                    value={cost(usage.costUsd)}
                  />
                </dl>
                {usage.providers.length > 0 && (
                  <details>
                    <summary className="cursor-pointer font-medium">{t('By model')}</summary>
                    <dl className="mt-1">
                      {usage.providers.map((row) => (
                        <Metric
                          key={JSON.stringify([row.provider, row.modelId])}
                          name={row.provider + ' · ' + row.modelId}
                          value={numeric(row.totalTokens) + ' · ' + cost(row.costUsd)}
                        />
                      ))}
                    </dl>
                  </details>
                )}
                <p className="text-tertiary">
                  {t('Estimates use available model prices. Your plan and actual bill may differ.')}
                </p>
              </>
            ) : (
              <p>{t('Token usage and cost are unknown.')}</p>
            )}
          </section>
          {runtimeId && (
            <CodeQuota task={task} active={active} teamId={teamId} runtimeId={runtimeId} />
          )}
          <section className={section}>
            <h3 className={heading}>{t('Session health')}</h3>
            <dl>
              <Metric name={t('Computer')} value={computer} />
              <Metric name={t('Access')} value={health(host)} />
              {host.version && <Metric name={t('Host version')} value={host.version} />}
              {host.state === 'connected' && (
                <>
                  <Metric
                    name={t('Terminal')}
                    value={
                      host.terminal === null
                        ? t('Checked on open')
                        : host.terminal
                          ? t('Supported')
                          : t('Unavailable')
                    }
                  />
                  <Metric
                    name={t('File attachments')}
                    value={
                      host.attachments == null
                        ? t('Checked on send')
                        : host.attachments
                          ? t('Supported')
                          : t('Unavailable')
                    }
                  />
                  <Metric
                    name={t('Embedded browser')}
                    value={host.browser ? t('Supported') : t('Unavailable')}
                  />
                </>
              )}
            </dl>
            {host.state === 'access' ? (
              <p>
                {t('Restore management and local execution access in Computers, then refresh.')}
              </p>
            ) : host.state === 'offline' ? (
              <p>{t('Open Ngertiin on this Computer to reconnect, then refresh.')}</p>
            ) : !host.exec ||
              host.terminal === false ||
              host.attachments === false ||
              !host.browser ? (
              <p>
                {t(
                  'Check for an update on this Computer. Some hosts support only a subset of workspace tools.',
                )}
              </p>
            ) : null}
            {task.runtimeState?.state === 'disconnected' && (
              <p>{t('Reconnect the runtime before retrying this turn.')}</p>
            )}
            <p className="text-tertiary">
              {t('Last checked')} · {new Date(query.dataUpdatedAt).toLocaleString()}
            </p>
          </section>
        </>
      )}
    </div>
  )
}
