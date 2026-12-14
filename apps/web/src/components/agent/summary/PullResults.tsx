import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { Checkbox } from '../../ui/checkbox'
import { Input } from '../../ui/input'
import { Textarea } from '../../ui/textarea'

import type { WorkspacePullRequestsModel } from './useWorkspacePullRequests.ts'
import type { PullReview } from '../../../lib/projectWorkspace'

const ciLabel = (ci: PullReview['ci']) =>
  ({
    failed: t('Checks failed'),
    pending: t('Checks pending'),
    passed: t('Checks passed'),
    none: t('No checks reported'),
    unavailable: t('Checks unavailable'),
  })[ci]

export function PullResults({ pulls }: { pulls: WorkspacePullRequestsModel }) {
  const {
    onOpenLink,
    lookup,
    review,
    title,
    setTitle,
    description,
    setDescription,
    base,
    setBase,
    draft,
    setDraft,
    busy,
    setConfirm,
    pending,
    input,
    inspect,
    link,
    settle,
    canCreate,
  } = pulls

  return (
    <>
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
              <Button
                variant="plain"
                className="text-left font-medium text-main hover:underline"
                onClick={() => onOpenLink(pull.url)}
              >
                #{pull.number} {pull.title}
              </Button>
              <p>
                {pull.draft
                  ? t('Draft')
                  : pull.state === 'merged'
                    ? t('Merged')
                    : pull.state === 'closed'
                      ? t('Closed')
                      : t('Open')}{' '}
                · → {pull.base}
                {pull.linkedResourceId ? ` · ${t('Linked')}` : ''}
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
                  <Input
                    value={base}
                    maxLength={512}
                    disabled={busy || Boolean(pending)}
                    onChange={(event) => setBase(event.target.value)}
                  />
                </label>
                <label>
                  {t('Title')}
                  <Input
                    value={title}
                    maxLength={256}
                    disabled={busy || Boolean(pending)}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                </label>
                <label>
                  {t('Description')}
                  <Textarea
                    value={description}
                    maxLength={32000}
                    disabled={busy || Boolean(pending)}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </label>
                <label className="flex items-center gap-1">
                  <Checkbox
                    checked={draft}
                    disabled={busy || Boolean(pending)}
                    onCheckedChange={setDraft}
                  />
                  {t('Draft pull request')}
                </label>
                <Button
                  size="sm"
                  disabled={busy || Boolean(pending) || !canCreate || !input}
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
    </>
  )
}
