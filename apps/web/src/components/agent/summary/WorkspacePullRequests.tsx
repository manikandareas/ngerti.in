import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { GitBranch, GitPullRequest, RefreshCw, SlidersHorizontal } from '../../code/icons'
import { Empty } from '../../secondary-sidebar/rows'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { IconButton } from '../../ui/icon-button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'
import { AppSelect } from '../../ui/select'

import { PullResults } from './PullResults'
import { useWorkspacePullRequests } from './useWorkspacePullRequests.ts'

export function WorkspacePullRequests({
  codePanel,
  ...props
}: Parameters<typeof useWorkspacePullRequests>[0] & { codePanel?: boolean }) {
  const pulls = useWorkspacePullRequests(props)
  const {
    context,
    setHeadRemote,
    setBaseRemote,
    setInstallation,
    busy,
    error,
    confirm,
    setConfirm,
    pending,
    local,
    pushRemotes,
    baseRemotes,
    head,
    destination,
    connection,
    input,
    reset,
    refresh,
    load,
    create,
    reconcile,
  } = pulls

  if (codePanel && context.isError)
    return (
      <Empty
        icon={<GitPullRequest />}
        title={t('Repository unavailable')}
        note={atlasErrorInfo(context.error).message}
      >
        <Button size="sm" variant="secondary" onClick={() => void context.refetch()}>
          {t('Retry')}
        </Button>
      </Empty>
    )

  if (context.isPending)
    return (
      <p className={codePanel ? 'p-3 text-xs text-secondary' : 'text-xs text-secondary'}>
        {t('Reading repository…')}
      </p>
    )
  if (context.isError)
    return (
      <div className="grid gap-1 text-xs text-secondary">
        <p>{atlasErrorInfo(context.error).message}</p>
        <Button size="sm" variant="secondary" onClick={() => void context.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )

  const sourceFields = (
    <>
      <label className="grid gap-1">
        {t('Push remote')}
        <AppSelect
          size="sm"
          className="min-w-0"
          ariaLabel={t('PR push remote')}
          disabled={busy || Boolean(pending)}
          value={head?.name ?? ''}
          onValueChange={(next) => {
            setHeadRemote(next)
            reset()
          }}
          options={pushRemotes.map((row) => ({
            value: row.name,
            label: `${row.name} · ${row.push ?? ''}`,
          }))}
        />
      </label>
      <label className="grid gap-1">
        {t('Base remote')}
        <AppSelect
          size="sm"
          className="min-w-0"
          ariaLabel={t('PR base remote')}
          disabled={busy || Boolean(pending)}
          value={destination?.name ?? ''}
          onValueChange={(next) => {
            setBaseRemote(next)
            reset()
          }}
          options={baseRemotes.map((row) => ({
            value: row.name,
            label: `${row.name} · ${row.fetch ?? ''}`,
          }))}
        />
      </label>
      {local?.installations.length ? (
        <label className="grid gap-1">
          {t('GitHub integration')}
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('PR GitHub integration')}
            disabled={busy || Boolean(pending)}
            value={String(connection?.id ?? '')}
            onValueChange={(next) => {
              setInstallation(Number(next))
              reset()
            }}
            options={local.installations.map((row) => ({
              value: String(row.id),
              label: row.label,
            }))}
          />
        </label>
      ) : (
        <p role="status">
          {t('Select an accessible GitHub integration in this Task’s credential settings.')}
        </p>
      )}
    </>
  )
  const hasRemotes = Boolean(pushRemotes.length && baseRemotes.length)
  const ready = Boolean(input && local?.head && local.commit)
  const note = !hasRemotes
    ? t('Add a GitHub remote to this checkout to find pull requests.')
    : !connection
      ? t('Select an accessible GitHub integration in this Task’s credential settings.')
      : !local?.head || !local.commit
        ? t('Commit this branch before looking up pull requests.')
        : [head?.push, connection.label].join(' · ')

  return (
    <div
      className={
        codePanel
          ? 'flex min-h-0 flex-1 flex-col text-xs text-secondary'
          : 'grid gap-2 text-xs text-secondary'
      }
    >
      {codePanel ? (
        <div className="code-panel-toolbar">
          <GitBranch size={15} className="ml-1 shrink-0 text-tertiary" />
          <span className="min-w-0 truncate px-1 text-main" title={local?.head ?? ''}>
            {local?.head ?? t('No committed branch')}
          </span>
          <span className="font-mono text-[11px] text-tertiary">{local?.commit?.slice(0, 7)}</span>
          <span className="flex-1" />
          {hasRemotes && (
            <Popover>
              <PopoverTrigger
                render={
                  <IconButton
                    size="sm"
                    icon={<SlidersHorizontal />}
                    label={t('Pull request settings')}
                  />
                }
              />
              <PopoverContent align="end" className="w-72">
                <div className="grid grid-cols-1 gap-3 overflow-auto p-2 text-xs text-secondary">
                  <PopoverTitle className="font-medium text-main">
                    {t('Pull request settings')}
                  </PopoverTitle>
                  {sourceFields}
                </div>
              </PopoverContent>
            </Popover>
          )}
          <IconButton
            size="sm"
            icon={<RefreshCw />}
            label={t('Refresh')}
            disabled={busy}
            onClick={() => void refresh()}
          />
        </div>
      ) : (
        <div className="flex items-center justify-between gap-1">
          <span className="min-w-0 truncate" title={local?.head ?? ''}>
            {local?.head ?? t('No committed branch')} {local?.commit?.slice(0, 7)}
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => void refresh()}>
            {t('Refresh')}
          </Button>
        </div>
      )}
      <div
        className={
          codePanel
            ? 'flex min-h-0 flex-1 flex-col gap-2 overflow-auto px-3 pb-3 scrollbar-thin'
            : 'contents'
        }
      >
        {local?.operations.map((row) => (
          <div key={row.operationId} className="grid gap-1 rounded border border-line-control p-2">
            <p>
              {row.state === 'unknown'
                ? t('Unconfirmed pull request')
                : t('Pull request awaiting link')}
            </p>
            <p className="break-all">
              {row.repository} · {row.head} → {row.base}
              {row.historical ? ` · ${t('Earlier checkout')}` : ''}
            </p>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void reconcile(row.operationId)}
            >
              {t('Check pull request receipt')}
            </Button>
          </div>
        ))}
        {codePanel ? (
          !pulls.lookup &&
          !pending && (
            <Empty icon={<GitPullRequest />} title={t('Branch pull requests')} note={note}>
              {ready && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void load()}>
                  {busy ? t('Working…') : t('Find pull requests')}
                </Button>
              )}
            </Empty>
          )
        ) : !hasRemotes ? (
          <p>
            {t(
              'Add an unambiguous github.com Git remote to this repository. Local or unsupported remotes cannot create pull requests.',
            )}
          </p>
        ) : (
          <>
            {sourceFields}
            <Button
              size="sm"
              disabled={!input || !local?.head || !local.commit || busy || Boolean(pending)}
              onClick={() => void load()}
            >
              {busy ? t('Working…') : t('Find pull requests')}
            </Button>
          </>
        )}
        <PullResults pulls={pulls} />
        {pending && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void create(pending)}
          >
            {t('Retry the same request')}
          </Button>
        )}
        {error && (
          <p role="alert" className="break-words text-status-danger">
            {error}
          </p>
        )}
      </div>
      {confirm && (
        <AppAlertDialog
          open
          title={t('Create pull request on GitHub?')}
          description={`${confirm.expected.headRepository}:${confirm.expected.head} → ${confirm.expected.baseRepository}:${confirm.base}\n${t('This creates an external pull request. It does not push, merge, or deploy anything.')}`}
          onConfirm={() => create(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
