import { useState } from 'react'

import { t } from '../../../i18n'
import { usesWorkspaceClient } from '../../../workspace-client'
import { RoutineImpact, SavePaused } from '../../routine-impact/RoutineImpact'
import { useRoutineImpact } from '../../routine-impact/useRoutineImpact'
import { Button } from '../../ui/button'
import { Tooltip } from '../../ui/tooltip'

import type { SummaryRoutinesModel } from './useSummaryRoutines'
import type { RoutineSchedule } from '../../routine-impact/impact'

type Kind = 'heartbeat' | 'loop'
const INTERVAL = { heartbeat: 15, loop: 60 }

function draftSchedule(kind: Kind, form?: FormData): RoutineSchedule {
  const interval = Number(form?.get('interval') ?? INTERVAL[kind])
  const maxRuns = Number(form?.get('maxRuns') ?? 0)

  return {
    kind: 'repeat',
    // The smallest interval the form accepts, while the field is empty or invalid.
    every: Math.max(1, interval) * (kind === 'loop' ? 1000 : 60_000),
    ...(kind === 'loop' ? { afterRun: true } : {}),
    ...(maxRuns > 0 ? { maxRuns } : {}),
  }
}

export function RoutineForm({ routines }: { routines: SummaryRoutinesModel }) {
  const {
    teamId,
    canCreateHeartbeat,
    groupRoutineBots,
    isPersonalLocalComputer,
    creating,
    setCreating,
    selfPaced,
    setSelfPaced,
    saving,
    saveRoutine,
    executorOptions,
  } = routines
  const [draft, setDraft] = useState<FormData>()
  const impact = useRoutineImpact(
    teamId,
    creating && !groupRoutineBots ? draftSchedule(creating, draft) : undefined,
    routines.runtimeId,
  )
  const start = (kind: Kind) => {
    setDraft(undefined)
    setSelfPaced(false)
    setCreating(kind)
  }

  return (
    <>
      {usesWorkspaceClient &&
        canCreateHeartbeat &&
        (creating ? (
          <form
            key={creating}
            className="grid gap-2 py-2 text-xs"
            onSubmit={(event) => void saveRoutine(event)}
            onChange={(event) => setDraft(new FormData(event.currentTarget))}
          >
            {isPersonalLocalComputer && !impact && (
              <Tooltip content={t('May be offline when the laptop sleeps')}>
                <span className="w-fit text-[11.5px] text-warning">{t('Runs on this laptop')}</span>
              </Tooltip>
            )}
            <label className="grid gap-1">
              {t('Name')}
              <input
                name="name"
                className="rounded-md border border-line-control bg-surface p-1.5"
                maxLength={100}
                required
              />
            </label>
            {groupRoutineBots && (
              <label className="grid gap-1">
                {t('Bot')}
                <select
                  name="executor"
                  defaultValue="auto"
                  className="rounded-md border border-line-control bg-surface p-1.5"
                >
                  {executorOptions}
                </select>
              </label>
            )}
            <label className="grid gap-1">
              {creating === 'loop' ? t('Check every (seconds)') : t('Check every (minutes)')}
              <input
                name="interval"
                type="number"
                min={1}
                max={creating === 'loop' ? 31_536_000 : 525600}
                defaultValue={INTERVAL[creating]}
                className="rounded-md border border-line-control bg-surface p-1.5"
                required
              />
            </label>
            {creating === 'loop' && (
              <details className="rounded-md border border-line-control p-2">
                <summary className="cursor-pointer">{t('Pacing and completion')}</summary>
                <div className="mt-2 grid gap-2">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selfPaced}
                      onChange={(event) => setSelfPaced(event.target.checked)}
                    />
                    {t('Slow down when results repeat')}
                  </label>
                  {selfPaced && (
                    <label className="grid gap-1">
                      {t('Longest interval (seconds)')}
                      <input
                        name="maxInterval"
                        type="number"
                        min={1}
                        max={31_536_000}
                        className="rounded-md border border-line-control bg-surface p-1.5"
                      />
                    </label>
                  )}
                  <label className="grid gap-1">
                    {t('Maximum runs')}
                    <input
                      name="maxRuns"
                      type="number"
                      min={1}
                      max={10_000}
                      className="rounded-md border border-line-control bg-surface p-1.5"
                    />
                  </label>
                  <label className="grid gap-1">
                    {t('Completion file name')}
                    <input
                      name="artifactName"
                      maxLength={160}
                      className="rounded-md border border-line-control bg-surface p-1.5"
                    />
                  </label>
                  <label className="grid gap-1">
                    {t('Required file contents')}
                    <textarea
                      name="exactText"
                      rows={2}
                      maxLength={16_384}
                      className="rounded-md border border-line-control bg-surface p-1.5"
                    />
                  </label>
                </div>
              </details>
            )}
            <label className="grid gap-1">
              {t('What to check')}
              <textarea
                name="instructions"
                rows={3}
                className="rounded-md border border-line-control bg-surface p-1.5"
                required
              />
            </label>
            <RoutineImpact impact={impact} />
            <div className="flex flex-wrap gap-1">
              <Button type="submit" size="sm" disabled={saving}>
                {creating === 'loop' ? t('Create Loop') : t('Create heartbeat')}
              </Button>
              <SavePaused impact={impact} disabled={saving} />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => setCreating(null)}
              >
                {t('Cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="ghost" onClick={() => start('heartbeat')}>
              {t('New heartbeat')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => start('loop')}>
              {t('New Loop')}
            </Button>
          </div>
        ))}
    </>
  )
}
