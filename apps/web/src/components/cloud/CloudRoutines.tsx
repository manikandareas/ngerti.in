import { useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from '../../api'
import { useCloud } from '../../api/cloud'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { openCloudPlan } from '../../views/onboarding/setup/agentSetupStore'
import { Button } from '../ui/button'

import { SupportCode } from './CloudHistory'
import { dateTime, noticeReason } from './format'

import type { CloudSummary, useCloudInbox } from '../../api/cloud'

export function CloudInboxItem({
  item,
  onOpen,
}: {
  item: ReturnType<typeof useCloudInbox>[number]
  onOpen: (id: string) => void
}) {
  return (
    <aside className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl bg-surface-sunken p-3 text-[13px] leading-5">
      <div className="min-w-0 flex-1 basis-[260px]">
        <button
          type="button"
          onClick={() => onOpen(item.sessionId)}
          className="max-w-full break-words text-left font-medium hover:underline"
        >
          {item.name}
        </button>
        <p className="text-secondary">{noticeReason(item.reason)}</p>
        <SupportCode value={item.ref} />
      </div>
      <Button size="sm" variant="secondary" onClick={openCloudPlan}>
        {t('Plan & usage')}
      </Button>
    </aside>
  )
}

export function CloudRoutines({ teamId, summary }: { teamId: string; summary: CloudSummary }) {
  const client = useQueryClient()
  const query = useCloud(teamId)
  const pause = useMutation({
    mutationFn: (id: string) => api.agentUpdateTrigger(id, { enabled: false }, teamId),
    retry: false,
    onSuccess: async () => {
      await Promise.all([
        query.refetch(),
        client.invalidateQueries({ queryKey: queryKeys.routines(teamId) }),
        client.invalidateQueries({ queryKey: ['home-routines', teamId] }),
      ])
    },
  })
  const enabled = summary.routines.filter((r) => r.enabled)

  return (
    <>
      {enabled.length > 0 && (
        <section className="space-y-2 text-[13px]">
          <h2 className="font-medium">{t('Routines using this allowance')}</h2>
          {enabled.map((row) => (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2" key={row.id}>
              <span className="min-w-0 flex-1 break-words">{row.name}</span>
              <Button
                variant="secondary"
                size="sm"
                disabled={pause.isPending}
                onClick={() => pause.mutate(row.id)}
              >
                {t('Pause Routine')}
              </Button>
            </div>
          ))}
          {pause.isError && <p role="alert">{t('Could not update this Routine')}</p>}
        </section>
      )}
      {pause.isSuccess && (
        <p className="text-[13px] text-secondary" role="status">
          {t('Routine paused')}
        </p>
      )}
      {summary.notices?.map((n) => {
        const routine = summary.routines.find((row) => row.ref === n.ref)

        return (
          <aside key={n.ref} className="rounded-xl bg-surface-sunken p-3 text-[13px] leading-5">
            {routine && <h3 className="break-words font-medium">{routine.name}</h3>}
            <p>{noticeReason(n.reason)}</p>
            <p className="text-secondary">
              {t('Review the schedule in Routines. Missed work won’t restart automatically.')}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-secondary">
              {dateTime(n.at)}
              <SupportCode value={n.ref} />
            </div>
          </aside>
        )
      })}
    </>
  )
}
