import { useQuery } from '@tanstack/react-query'
import { Download, History, Check, X, KeyRound, Clock, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { request } from '../../workspace-request'
import { LoadFailed } from '../settings/shared'

import { usePrivateAccess } from './access'

const labels = {
  created: t('Credential added'),
  updated: t('Credential replaced'),
  deleted: t('Credential revoked'),
  disabled: t('Credential disabled'),
  enabled: t('Credential enabled'),
  removed: t('Removed from Mac Keychain'),
  requested: t('Sign-in requested'),
  approved: t('Approved once'),
  denied: t('Sign-in denied'),
  cancelled: t('Request cancelled'),
  expired: t('Request expired'),
  manual: t('Manual sign-in selected'),
  started: t('Protected sign-in started'),
  failed: t('Sign-in failed'),
  completed: t('Report retrieved'),
  verification_required: t('Owner verification needed'),
  unknown: t('Sign-in outcome unknown'),
  reconciled: t('Outcome confirmed after reconnecting'),
  stop_requested: t('Stop requested'),
}

const eventIcons: Partial<Record<keyof typeof labels, typeof History>> = {
  approved: ShieldCheck,
  completed: Check,
  failed: X,
  denied: X,
  cancelled: X,
  created: KeyRound,
  updated: KeyRound,
  requested: Clock,
  expired: Clock,
}

type Activity = {
  events: { id: string; action: keyof typeof labels; at: string }[]
  reports?: {
    id: string
    at: string
    report: { year: number; month: number; presentDays: number; absentDays: number }
  }[]
}

export function WebsiteActivityButton({
  teamId,
  compact = false,
}: {
  teamId: string
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const access = usePrivateAccess(teamId)

  if (!access) return null

  return (
    <>
      <Button size="sm" variant={compact ? 'secondary' : 'ghost'} onClick={() => setOpen(true)}>
        {!compact && <History className="size-3.5" />}
        {compact ? t('View activity') : t('My credential activity')}
      </Button>
      {open && <WebsiteActivity teamId={teamId} onClose={() => setOpen(false)} />}
    </>
  )
}

export function WebsiteActivity({
  teamId,
  id,
  name,
  onClose,
}: {
  teamId: string
  id?: string
  name?: string
  onClose: () => void
}) {
  const scope = usePrivateAccess(teamId)
  const base = `/teams/${teamId}/website-credentials`
  const activityPath = id ? `${base}/${id}/activity` : `${base}/activity`
  const query = useQuery({
    queryKey: ['private-website-activity', scope?.userId, teamId, id],
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) => request<Activity>(activityPath, 'GET', undefined, 15_000, signal),
  })
  const [busy, setBusy] = useState(false)

  async function download() {
    setBusy(true)
    try {
      const { events } = await request<Activity>(`${base}/activity/export`)
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(events, null, 2)], { type: 'application/json' }),
      )
      const link = document.createElement('a')

      link.download = 'credential-activity.json'
      link.href = url
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      toast.error(t('Could not export activity.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={t('My credential activity')}
      headerLeading={<History className="mt-0.5 size-4 shrink-0 text-secondary" />}
      onClose={onClose}
      width={510}
      description={
        id ? (
          <span className="[overflow-wrap:anywhere]">
            {name && <bdi className="block font-medium text-main">{name}</bdi>}
            {t('Only you can see this history.')}
          </span>
        ) : (
          t('Only you can see this history. Exports exclude login details and reports.')
        )
      }
      footer={
        !id && (
          <div className="flex justify-end px-5 py-3">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !query.data?.events.length}
              onClick={() => void download()}
            >
              <Download className="size-3.5" />
              {t('Export activity')}
            </Button>
          </div>
        )
      }
    >
      <div className="px-5 py-4">
        {query.isError ? (
          <LoadFailed
            message={t('Could not load activity.')}
            onRetry={() => void query.refetch()}
          />
        ) : query.isPending ? (
          <p role="status">{t('Loading…')}</p>
        ) : !query.data.events.length ? (
          <p className="py-8 text-center text-[13px] text-secondary">{t('No activity yet.')}</p>
        ) : (
          <>
            {query.data.reports && query.data.reports.length > 0 && (
              <details className="mb-4 rounded-lg bg-surface-sunken px-3 py-2.5 text-[13px]">
                <summary className="cursor-pointer font-medium">
                  {t('Recent attendance reports')}
                </summary>
                {query.data.reports.map(({ id: reportId, report }) => (
                  <p key={reportId} className="mt-2 text-secondary">
                    {t('{month}/{year} · {present} days present, {absent} absent', {
                      month: report.month,
                      year: report.year,
                      present: report.presentDays,
                      absent: report.absentDays,
                    })}
                  </p>
                ))}
              </details>
            )}
            <ol className="space-y-1">
              {query.data.events.map((event, index) => {
                const date = new Date(event.at)
                const day = date.toLocaleDateString(undefined, { dateStyle: 'medium' })
                const previous = query.data.events[index - 1]
                const showDate =
                  !previous || new Date(previous.at).toDateString() !== date.toDateString()
                const Icon = eventIcons[event.action] ?? History

                return (
                  <li key={event.id} className={showDate && index ? 'pt-3' : undefined}>
                    {showDate && <h3 className="mb-1 text-xs font-medium text-tertiary">{day}</h3>}
                    <div className="flex items-center gap-3 py-1.5 text-[13px]">
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-sunken text-secondary">
                        <Icon className="size-3.5" />
                      </span>
                      <span className="flex-1">{labels[event.action]}</span>
                      <time
                        className="text-xs tabular-nums text-tertiary"
                        dateTime={event.at}
                        title={date.toLocaleString()}
                      >
                        {date.toLocaleTimeString(undefined, { timeStyle: 'short' })}
                      </time>
                    </div>
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </div>
    </Modal>
  )
}
