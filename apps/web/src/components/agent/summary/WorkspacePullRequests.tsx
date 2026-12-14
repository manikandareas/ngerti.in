import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import { t } from '../../../i18n'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { AppSelect } from '../../ui/select'

import { PullResults } from './PullResults'
import { useWorkspacePullRequests } from './useWorkspacePullRequests.ts'

export function WorkspacePullRequests(props: Parameters<typeof useWorkspacePullRequests>[0]) {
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

  if (context.isPending) return <p className="text-xs text-secondary">{t('Reading repository…')}</p>
  if (context.isError)
    return (
      <div className="grid gap-1 text-xs text-secondary">
        <p>{atlasErrorInfo(context.error).message}</p>
        <Button size="sm" variant="secondary" onClick={() => void context.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )

  return (
    <div className="grid gap-2 text-xs text-secondary">
      <div className="flex items-center justify-between gap-1">
        <span className="min-w-0 truncate" title={local?.head ?? ''}>
          {local?.head ?? t('No committed branch')} {local?.commit?.slice(0, 7)}
        </span>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void refresh()}>
          {t('Refresh')}
        </Button>
      </div>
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
      {!pushRemotes.length || !baseRemotes.length ? (
        <p>
          {t(
            'Add an unambiguous github.com Git remote to this repository. Local or unsupported remotes cannot create pull requests.',
          )}
        </p>
      ) : (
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
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void create(pending)}>
          {t('Retry the same request')}
        </Button>
      )}
      {error && (
        <p role="alert" className="break-words text-status-danger">
          {error}
        </p>
      )}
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
