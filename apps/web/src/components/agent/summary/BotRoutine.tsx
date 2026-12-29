import { ArrowUpRight, ChevronRight } from 'lucide-react'

import { t } from '../../../i18n'
import { PixelIcon } from '../../secondary-sidebar/PixelIcon'

import { nextRunLabel, routineLabel, routineTime, routineName } from './triggerLabels'

import type { SummaryRoutinesModel } from './useSummaryRoutines'
import type { AgentTrigger } from '../../../api/agent-trigger-types'
import type { ReactNode } from 'react'

export function BotRoutine({
  trigger,
  routines,
  open,
  onExpand,
  toggle,
  action,
  children,
}: {
  trigger: AgentTrigger
  routines: SummaryRoutinesModel
  open: boolean
  onExpand: () => void
  toggle: ReactNode
  action: ReactNode
  children: ReactNode
}) {
  const { owner, currentChatId, onOpenSession } = routines
  const destination = owner?.dmChannelId
  const proactive = trigger.proactive
  const next =
    trigger.enabled && !trigger.loopProgress?.reason && !trigger.loopInProgress && trigger.nextRunAt
  const showNext = !proactive?.checkState && trigger.enabled && !trigger.loopProgress?.reason
  const recipient =
    proactive && trigger.canManage && currentChatId !== destination ? owner?.chiefName : undefined
  const canOpen =
    destination &&
    onOpenSession &&
    proactive?.delivered &&
    proactive.channelId === destination &&
    !proactive.checkState
  const quiet = !proactive?.checkState && trigger.heartbeatOutcome === 'quiet' && trigger.lastRunAt

  return (
    <div className="bot-routine" data-expanded={open}>
      <div className="flex items-center gap-1 pl-2 pr-4">
        <button
          type="button"
          aria-expanded={open}
          onClick={onExpand}
          className="group flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left"
        >
          <span
            className={`bot-routine-icon px-corners flex size-10 shrink-0 items-center justify-center ${trigger.enabled ? 'text-main' : 'text-tertiary'}`}
          >
            <PixelIcon name={proactive ? 'Bell' : 'Routines'} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span
                className="truncate text-[13px] font-semibold text-main"
                title={routineName(trigger)}
              >
                {routineName(trigger)}
              </span>
              <ChevronRight
                className={`size-3.5 shrink-0 text-tertiary group-hover:text-main ${open ? 'rotate-90' : ''}`}
              />
            </span>
            <span className="mt-1 block text-xs leading-4 text-secondary">
              {routineLabel(trigger)}
              {open && showNext && next && (
                <span className="text-tertiary">
                  {' '}
                  ·{' '}
                  <time dateTime={next}>
                    {t('Next {time}', { time: routineTime(trigger, next) })}
                  </time>
                </span>
              )}
            </span>
          </span>
        </button>
        {open && toggle}
      </div>
      {open && (
        <div className="mx-4 grid min-w-0 gap-3 pb-3 pt-1 text-xs leading-5 text-main [overflow-wrap:anywhere]">
          {proactive && (
            <p className="text-secondary">
              {t(
                'Your Bot checks for updates and flags important changes. You can pause these checks here.',
              )}
            </p>
          )}
          {showNext && !next && <p className="text-tertiary">{nextRunLabel(trigger)}</p>}
          <dl className="empty:hidden">
            {recipient && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-tertiary">{t('Updates')}</dt>
                <dd className="min-w-0 text-right text-secondary">
                  {canOpen && destination && onOpenSession ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 hover:underline"
                      onClick={() => onOpenSession(destination)}
                    >
                      {t('DM with {name}', { name: recipient })}
                      <ArrowUpRight className="size-3.5" />
                    </button>
                  ) : (
                    t('DM with {name}', { name: recipient })
                  )}
                </dd>
              </div>
            )}
          </dl>
          {children}
          {(quiet || action) && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control pt-2.5">
              {quiet && (
                <span className="text-[11.5px] text-tertiary">
                  {t('No changes')} ·{' '}
                  <time className="tabular-nums" dateTime={quiet}>
                    {routineTime(trigger, quiet)}
                  </time>
                </span>
              )}
              {action}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
