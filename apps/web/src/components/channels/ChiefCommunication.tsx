import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { saveCommunicationHours, useProactiveSettings } from '../../api/proactive'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import type { ProactiveSettings } from '../../api/proactive'

const hour = (value: number) => `${String(value).padStart(2, '0')}:00`

export function ChiefCommunication({ teamId, botId }: { teamId: string; botId: string }) {
  const { data, refetch } = useProactiveSettings(teamId)
  const client = useQueryClient()
  const [draft, setDraft] = useState<ProactiveSettings>()
  const [busy, setBusy] = useState(false)

  if (data?.chiefBotId !== botId) return null
  const { activeHours, timeZone } = draft ?? data

  async function save() {
    if (!draft || busy) return
    setBusy(true)
    try {
      const next = await saveCommunicationHours(teamId, {
        expectedRevision: draft.revision,
        timeZone: draft.timeZone.trim(),
        activeHours: draft.activeHours,
      })

      client.setQueryData(queryKeys.proactive(teamId), next)
      setDraft(undefined)
    } catch (error) {
      const current = await refetch()

      if (current.data && current.data.revision !== draft.revision) setDraft(undefined)
      toast.apiError(t('Could not save communication hours'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mx-3 my-3 space-y-2 rounded-xl bg-state-hover px-3 py-2.5 text-[12px] text-secondary">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-main">{t('Communication hours')}</h3>
        {!draft && (
          <button
            type="button"
            className="text-link hover:underline"
            onClick={() => setDraft(data)}
          >
            {t('Edit')}
          </button>
        )}
      </div>
      {draft ? (
        <>
          <div className="flex items-center gap-2">
            {(['from', 'until'] as const).map((end) => (
              <label className="flex flex-1 flex-col gap-1" key={end}>
                {end === 'from' ? t('Start') : t('End')}
                <select
                  value={activeHours[end]}
                  disabled={busy}
                  className="rounded-md border border-line-control bg-surface px-1.5 py-1 text-main tabular-nums"
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      activeHours: { ...activeHours, [end]: Number(event.target.value) },
                    })
                  }
                >
                  {Array.from({ length: 24 }, (_, i) => i + (end === 'from' ? 0 : 1)).map((n) => (
                    <option key={n} value={n}>
                      {hour(n)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-1">
            {t('Time zone')}
            <input
              className="w-full rounded-md border border-line-control bg-surface px-2 py-1 text-main"
              value={timeZone}
              list="chief-zone-options"
              autoComplete="off"
              disabled={busy}
              onChange={(event) => setDraft({ ...draft, timeZone: event.target.value })}
            />
            <datalist id="chief-zone-options">
              {['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])].map((zone) => (
                <option value={zone} key={zone} />
              ))}
            </datalist>
          </label>
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(undefined)}>
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={busy || !timeZone.trim() || activeHours.from === activeHours.until}
              onClick={() => void save()}
            >
              {t('Save')}
            </Button>
          </div>
        </>
      ) : (
        <p className="tabular-nums">
          {hour(activeHours.from)} – {hour(activeHours.until)} · {timeZone}
        </p>
      )}
      <p>
        {t(
          'All Bots use these hours for updates in this workspace. Urgent alerts can arrive anytime.',
        )}
      </p>
      {data.differingSchedules && (
        <p>{t('Your Bots previously used different hours. Review the shared schedule.')}</p>
      )}
      {data.deliveryWarning && <p role="status">{t('Updates are waiting')}</p>}
      {data.notificationWarning && (
        <p role="status">{t('Some notifications are delayed. Your updates are in this chat.')}</p>
      )}
    </section>
  )
}
