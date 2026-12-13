import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { t } from '../../../i18n'
import { atlasErrorInfo } from '../../../../host/atlas/error.ts'
import {
  createWorkspacePull,
  inspectWorkspacePull,
  linkWorkspacePull,
  lookupWorkspacePulls,
  reconcileWorkspacePull,
  settleWorkspacePull,
  workspacePullContext,
  workspaceBindingQueryKey,
} from '../../../lib/projectWorkspace'
import { applyChange } from '../../channels/agentChanges'
import { Button } from '../../ui/button'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { toast } from '../../ui/toast'
import type {
  PullCreate,
  PullItem,
  PullLookup,
  PullNumber,
  PullReview,
  PullSelection,
} from '../../../lib/projectWorkspace'

const inputClass = 'w-full min-w-0 rounded border border-line-control bg-surface p-1.5 text-xs'
const ciLabel = (ci: PullReview['ci']) =>
  ({
    failed: t('Checks failed'),
    pending: t('Checks pending'),
    passed: t('Checks passed'),
    none: t('No checks reported'),
    unavailable: t('Checks unavailable'),
  })[ci]

export function WorkspacePullRequests({
  teamId,
  sessionId,
  binding,
  repository,
  onOpenLink,
}: {
  teamId: string
  sessionId: string
  binding: import('../../../lib/projectWorkspace').WorkspaceBinding
  repository?: string
  onOpenLink: (url: string) => void
}) {
  const client = useQueryClient()
  const baseKey = workspaceBindingQueryKey(teamId, sessionId, binding)
  const context = useQuery({
    queryKey: [...baseKey, 'pulls', repository],
    queryFn: () => workspacePullContext(teamId, sessionId, repository),
    retry: false,
    staleTime: 5_000,
  })
  const [headRemote, setHeadRemote] = useState(''),
    [baseRemote, setBaseRemote] = useState(''),
    [installation, setInstallation] = useState(0)
  const [lookup, setLookup] = useState<PullLookup | null>(null),
    [review, setReview] = useState<PullReview | null>(null)
  const [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [base, setBase] = useState(''),
    [draft, setDraft] = useState(true)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [confirm, setConfirm] = useState<PullCreate | null>(null),
    [pending, setPending] = useState<PullCreate | null>(null)
  const local = context.data
  const pushRemotes = local?.remotes.filter((row) => row.push) ?? []
  const baseRemotes = local?.remotes.filter((row) => row.fetch) ?? []
  const head = pushRemotes.find((row) => row.name === headRemote) ?? pushRemotes[0]
  const destination =
    baseRemotes.find((row) => row.name === baseRemote) ??
    baseRemotes.find((row) => row.name === head?.name) ??
    baseRemotes[0]
  const connection =
    local?.installations.find((row) => row.id === installation) ?? local?.installations[0]
  const input: PullSelection | undefined =
    head && destination && connection
      ? {
          repository,
          headRemote: head.name,
          baseRemote: destination.name,
          installationId: connection.id,
        }
      : undefined
  const reset = () => {
    setLookup(null)
    setReview(null)
    setBase('')
    setError('')
  }
  const refresh = async () => {
    reset()
    await context.refetch()
  }
  const load = async () => {
    if (!input) return
    setBusy(true)
    setError('')
    setReview(null)
    try {
      const result = await lookupWorkspacePulls(teamId, sessionId, input)

      setLookup(result)
      setBase(result.defaultBranch)
    } catch (err) {
      setLookup(null)
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const numberInput = (pull: PullItem): PullNumber | undefined =>
    input && lookup ? { ...input, expected: lookup.target, number: pull.number } : undefined
  const invalidate = () => {
    applyChange(client, { teamId, sessionId })
    void client.invalidateQueries({ queryKey: baseKey })
  }
  const inspect = async (pull: PullItem) => {
    const payload = numberInput(pull)

    if (!payload) return
    setBusy(true)
    setError('')
    try {
      setReview(await inspectWorkspacePull(teamId, sessionId, payload))
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const updatePull = (pull: PullItem, resourceId?: string) =>
    setLookup((prev) =>
      prev
        ? {
            ...prev,
            pulls: [
              { ...pull, linkedResourceId: resourceId ?? pull.linkedResourceId },
              ...prev.pulls.filter((row) => row.number !== pull.number),
            ],
          }
        : prev,
    )
  const link = async (pull: PullItem) => {
    const payload = numberInput(pull)

    if (!payload) return
    setBusy(true)
    setError('')
    try {
      const result = await linkWorkspacePull(teamId, sessionId, payload)

      updatePull(result.pull, result.resource.id)
      setReview((prev) =>
        prev?.number === pull.number ? { ...prev, linkedResourceId: result.resource.id } : prev,
      )
      toast.success(t('Pull request linked'))
      invalidate()
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const showResult = (result: Awaited<ReturnType<typeof createWorkspacePull>>) => {
    setPending(null)
    invalidate()
    setReview(null)
    if (result.linkPending) {
      setError(
        t(
          'GitHub confirmed the pull request, but the Task link is pending. Check the operation receipt.',
        ),
      )

      return
    }
    // A historical receipt may refer to another checkout; refresh before showing it in this list.
    reset()
    toast.success(
      result.confirmation === 'created' ? t('Pull request created') : t('Pull request confirmed'),
    )
    if (result.headChanged)
      setError(
        t(
          'GitHub reports a different head commit than the one previewed. Review the pull request.',
        ),
      )
  }
  const create = async (payload: PullCreate) => {
    setBusy(true)
    setError('')
    setPending(payload)
    try {
      showResult(await createWorkspacePull(teamId, sessionId, payload))
    } catch (err) {
      const info = atlasErrorInfo(err)

      setError(info.message)
      if (
        [
          'project_pr_failed',
          'project_pr_reconcile_required',
          'project_pr_target_changed',
          'project_pr_not_pushed',
          'project_pr_base_invalid',
          'credential_not_selected',
          'project_pr_base_unavailable',
          'project_checkout_busy',
          'task_busy',
        ].includes(info.code ?? '')
      )
        setPending(null)
      void context.refetch()
    } finally {
      setBusy(false)
    }
  }
  const reconcile = async (operationId: string) => {
    setBusy(true)
    setError('')
    try {
      showResult(await reconcileWorkspacePull(teamId, sessionId, operationId))
    } catch (err) {
      setError(atlasErrorInfo(err).message)
      void context.refetch()
    } finally {
      setBusy(false)
    }
  }
  const settle = async (pull: PullItem) => {
    const payload = numberInput(pull)

    if (!payload || !pull.linkedResourceId) return
    setBusy(true)
    setError('')
    try {
      await settleWorkspacePull(teamId, sessionId, {
        ...payload,
        resourceId: pull.linkedResourceId,
      })
      toast.success(t('Task settled'))
      invalidate()
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  const canCreate =
    !!lookup?.pushed &&
    lookup.baseWritable &&
    !!base.trim() &&
    !!title.trim() &&
    !(
      lookup.target.headRepositoryId === lookup.target.baseRepositoryId &&
      base.trim() === lookup.target.head
    )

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
            {row.historical ? ' · ' + t('Earlier checkout') : ''}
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
            <select
              aria-label={t('PR push remote')}
              className={inputClass}
              disabled={busy || !!pending}
              value={head?.name ?? ''}
              onChange={(event) => {
                setHeadRemote(event.target.value)
                reset()
              }}
            >
              {pushRemotes.map((row) => (
                <option key={row.name} value={row.name}>
                  {row.name} · {row.push}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            {t('Base remote')}
            <select
              aria-label={t('PR base remote')}
              className={inputClass}
              disabled={busy || !!pending}
              value={destination?.name ?? ''}
              onChange={(event) => {
                setBaseRemote(event.target.value)
                reset()
              }}
            >
              {baseRemotes.map((row) => (
                <option key={row.name} value={row.name}>
                  {row.name} · {row.fetch}
                </option>
              ))}
            </select>
          </label>
          {local?.installations.length ? (
            <label className="grid gap-1">
              {t('GitHub integration')}
              <select
                aria-label={t('PR GitHub integration')}
                className={inputClass}
                disabled={busy || !!pending}
                value={connection?.id ?? ''}
                onChange={(event) => {
                  setInstallation(Number(event.target.value))
                  reset()
                }}
              >
                {local.installations.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p role="status">
              {t('Select an accessible GitHub integration in this Task’s credential settings.')}
            </p>
          )}
          <Button
            size="sm"
            disabled={!input || !local?.head || !local.commit || busy || !!pending}
            onClick={() => void load()}
          >
            {busy ? t('Working…') : t('Find pull requests')}
          </Button>
        </>
      )}
      {lookup && (
        <>
          <p className="break-all">
            {lookup.target.headRepository}:{lookup.target.head} → {lookup.target.baseRepository}
          </p>
          {lookup.truncated && (
            <p>{t('Pull request results are limited. Review older requests on GitHub.')}</p>
          )}
          {lookup.pulls.map((pull) => (
            <div key={pull.number} className="grid gap-1 border-b border-line-control pb-2">
              <button
                className="text-left font-medium text-main hover:underline"
                onClick={() => onOpenLink(pull.url)}
              >
                #{pull.number} {pull.title}
              </button>
              <p>
                {pull.draft
                  ? t('Draft')
                  : pull.state === 'merged'
                    ? t('Merged')
                    : pull.state === 'closed'
                      ? t('Closed')
                      : t('Open')}{' '}
                · → {pull.base}
                {pull.linkedResourceId ? ' · ' + t('Linked') : ''}
              </p>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => void inspect(pull)}
                >
                  {t('Review status')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => void link(pull)}
                >
                  {pull.linkedResourceId ? t('Verify link') : t('Link to task')}
                </Button>
              </div>
              {review?.number === pull.number && (
                <div className="grid gap-1 rounded border border-line-control p-2">
                  <p>
                    {ciLabel(review.ci)}
                    {review.checkCount !== null ? ` · ${review.checkCount} ${t('checks')}` : ''}
                  </p>
                  {review.health === 'conflict' && <p>{t('Merge conflict')}</p>}
                  {review.reviews === null ? (
                    <p>{t('Reviews unavailable')}</p>
                  ) : review.reviews.length ? (
                    review.reviews.map((row) => (
                      <p key={row.user} className="break-all">
                        {row.user} ·{' '}
                        {row.state === 'APPROVED' ? t('Approved') : t('Changes requested')}
                      </p>
                    ))
                  ) : (
                    <p>{t('No review decisions')}</p>
                  )}
                </div>
              )}
              {pull.state === 'merged' &&
                pull.linkedResourceId &&
                pull.headCommit === lookup.target.commit &&
                !lookup.dirty && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void settle(pull)}
                  >
                    {t('Settle from merged PR')}
                  </Button>
                )}
            </div>
          ))}
          {!lookup.pulls.length && <p>{t('No pull requests for this branch.')}</p>}
          <div className="grid gap-1 border-t border-line-control pt-2">
            <p className="font-medium text-main">{t('Create pull request')}</p>
            {!lookup.pushed ? (
              <p>
                {t(
                  'Push the current commit explicitly from Git first. No automatic push is performed.',
                )}
              </p>
            ) : !lookup.baseWritable ? (
              <p>
                {t(
                  'Check that the base repository accepts pull requests and the selected installation has write access.',
                )}
              </p>
            ) : (
              <>
                {lookup.dirty && (
                  <p>
                    {t('Only the pushed commit will be included. Uncommitted files stay local.')}
                  </p>
                )}
                <label>
                  {t('Base branch')}
                  <input
                    className={inputClass}
                    value={base}
                    maxLength={512}
                    disabled={busy || !!pending}
                    onChange={(event) => setBase(event.target.value)}
                  />
                </label>
                <label>
                  {t('Title')}
                  <input
                    className={inputClass}
                    value={title}
                    maxLength={256}
                    disabled={busy || !!pending}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </label>
                <label>
                  {t('Description')}
                  <textarea
                    className={inputClass}
                    value={description}
                    maxLength={32000}
                    disabled={busy || !!pending}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={draft}
                    disabled={busy || !!pending}
                    onChange={(event) => setDraft(event.target.checked)}
                  />
                  {t('Draft pull request')}
                </label>
                <Button
                  size="sm"
                  disabled={busy || !!pending || !canCreate || !input}
                  onClick={() => {
                    if (input)
                      setConfirm({
                        ...input,
                        expected: lookup.target,
                        operationId: crypto.randomUUID(),
                        base: base.trim(),
                        title: title.trim(),
                        body: description,
                        draft,
                      })
                  }}
                >
                  {t('Create pull request')}
                </Button>
              </>
            )}
          </div>
        </>
      )}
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
