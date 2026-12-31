import { useState } from 'react'

import { useCloudAction } from '../../api/cloud'
import { t } from '../../i18n'
import { Modal } from '../Modal'
import { Scenery } from '../runtime/Scenery'
import { Button } from '../ui/button'

import { number } from './format'

import type { CloudSummary } from '../../api/cloud'
import type { ReactNode } from 'react'

export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1.5">
      <dt className="text-secondary">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-main [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  )
}

export function CloudNotice({
  teamId,
  summary,
  close,
  onAccepted,
  acceptLabel,
  teamName,
}: {
  teamId: string
  summary: CloudSummary
  close: () => void
  onAccepted?: () => void
  acceptLabel?: string
  teamName?: string
}) {
  const decision = useCloudAction(teamId)
  const [opened] = useState(() => summary.offer)
  const [revision] = useState(summary.revision)

  if (!opened) return null
  const changed =
    revision !== summary.revision ||
    opened.version !== summary.offer?.version ||
    (opened.decisionRevision !== summary.offer.decisionRevision && !decision.isPending)
  const revoke = opened.accepted

  function confirmLabel() {
    if (decision.isPending) return t('Saving…')
    if (revoke) return t('Withdraw consent')

    return onAccepted ? (acceptLabel ?? t('Agree & send')) : t('I agree')
  }

  function confirm() {
    if (!opened || changed || decision.isPending) return
    decision.mutate(
      {
        action: 'ai-consent',
        body: {
          version: opened.version,
          revision,
          decisionRevision: opened.decisionRevision,
          accepted: !revoke,
        },
      },
      {
        onSuccess: () => {
          close()
          if (!revoke) onAccepted?.()
        },
      },
    )
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!decision.isPending) close()
      }}
      width={448}
      headerArtwork={<Scenery scene="cloud" />}
      title={revoke ? t('Ngertiin AI processing') : t('Before using Ngertiin AI')}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button variant="ghost" disabled={decision.isPending} onClick={close}>
            {t('Cancel')}
          </Button>
          <Button disabled={decision.isPending || changed} onClick={confirm}>
            {confirmLabel()}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 py-4 text-[13px] leading-5 text-secondary">
        <p>
          {t(
            'To answer your request, Ngertiin sends your messages, chat context, tool results and relevant file contents to the following provider.',
          )}
        </p>
        <dl className="rounded-xl bg-surface-sunken px-3 py-2">
          <Detail label={t('Model provider')}>{opened.processor}</Detail>
          <Detail label={t('Processing location')}>{opened.location}</Detail>
          <Detail label={t('Model')}>{opened.model}</Detail>
          <Detail label={t('AI credits and time')}>{teamName ?? summary.teamName}</Detail>
        </dl>
        <p>
          {t(
            'This also covers Routines you enable. If the provider or terms change, we’ll ask again.',
          )}
        </p>
        <p>
          {t(
            'Each run is limited to {credits} credits and {minutes} minutes. Each call accepts up to {input} input tokens and {output} output tokens.',
            {
              credits: opened.limits.credits,
              minutes: opened.limits.minutes,
              input: number(opened.limits.input),
              output: number(opened.limits.output),
            },
          )}
        </p>
        <p className="text-xs">
          {revoke
            ? t(
                'Withdrawing consent stops further managed calls, including Routines. Confirmed usage remains on your plan.',
              )
            : t('You can withdraw consent in Plan & usage.')}
        </p>
        {changed && (
          <p role="alert">{t('This selection changed. Close and review the latest details.')}</p>
        )}
        {!changed && decision.isError && (
          <p role="alert">{t('Could not save your decision. Refresh and try again.')}</p>
        )}
      </div>
    </Modal>
  )
}

export function RequestAccess({ teamId, summary }: { teamId: string; summary: CloudSummary }) {
  const mutation = useCloudAction(teamId)

  if (summary.accessRequested)
    return (
      <p role="status" className="text-sm text-secondary">
        {t('Access requested. Your administrator will review it.')}
      </p>
    )
  if (!summary.actions.requestAccess) return null

  return (
    <div className="space-y-2 text-sm">
      <p className="text-secondary">
        {t('Ask your administrator for Cloud access, or use your own setup.')}
      </p>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={mutation.isPending}
        onClick={() =>
          mutation.mutate({ action: 'access-requests', body: { revision: summary.revision } })
        }
      >
        {mutation.isPending ? t('Sending…') : t('Request Cloud access')}
      </Button>
      {mutation.isError && (
        <p role="alert">{t('Could not request access. Check your connection and try again.')}</p>
      )}
    </div>
  )
}
