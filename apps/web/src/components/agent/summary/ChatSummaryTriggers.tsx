import { Clock, Loader2, Repeat } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { scheduleSummary } from '../../../views/triggers/cron'
import { usesWorkspaceClient } from '../../../workspace-client'
import { say } from '../../routine-impact/copy'
import { ResumeImpact } from '../../routine-impact/RoutineImpact'
import { Empty } from '../../secondary-sidebar/rows'
import { Button } from '../../ui/button'
import { Switch } from '../../ui/Switch'

import { BotRoutine } from './BotRoutine'
import { BotSection } from './BotSection'
import { ProactiveWatches } from './ProactiveWatches'
import { RoutineForm } from './RoutineForm'
import { nextRunLabel, checkStatus, urgentTopics } from './triggerLabels.ts'
import { useSummaryRoutines } from './useSummaryRoutines'

export function ChatSummaryTriggers(
  props: Parameters<typeof useSummaryRoutines>[0] & {
    bot?: boolean
    routineAction?: React.ReactNode
  },
) {
  const [expanded, setExpanded] = useState<string>()
  const routines = useSummaryRoutines(props)
  const {
    teamId,
    currentChatId,
    onOpenSession,
    groupRoutineBots,
    owner,
    triggers,
    loaded,
    error,
    pending,
    update,
    markNotUrgent,
    checkNow,
    canRetry,
    executorOptions,
  } = routines

  return (
    <BotSection
      title={t('Routines')}
      disclosure={
        props.bot
          ? {
              icon: 'Routines',
              count: triggers.length,
              expanded: Boolean(error || triggers.length),
            }
          : undefined
      }
    >
      {error && (
        <p role="alert" className="px-2.5 py-2 text-[12px] text-status-danger">
          {t('Could not load or update this Routine. Try again.')}
        </p>
      )}
      {!loaded && !error && (
        <Empty compact icon={<Loader2 className="animate-spin" />} title={t('Loading…')} />
      )}
      {!props.bot && loaded && triggers.length === 0 && (
        <Empty
          compact
          icon={<Repeat />}
          title={t('No routines yet')}
          note={
            groupRoutineBots?.length === 0
              ? t('Add a Bot you own to schedule recurring work.')
              : t('Checks that run on a schedule show here.')
          }
        />
      )}
      {props.bot && loaded && !triggers.length && (
        <p className="px-2 py-1 text-xs text-tertiary">{t('No routines yet')}</p>
      )}
      {triggers.map((trigger) => {
        const open = !props.bot || expanded === trigger.id
        const setup = routines.waitingForSetup && Boolean(trigger.proactive) && !trigger.enabled
        const icon = (
          <span className="ssr-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-main">
            {trigger.loopSchedule ? <Repeat className="size-4" /> : <Clock className="size-4" />}
          </span>
        )
        const title = (
          <>
            <span className="block break-words text-[13px] font-medium leading-[18px] text-main">
              {trigger.name}
            </span>
            <span className="block text-[11.5px] leading-4 text-tertiary">
              {trigger.triggerType === 'heartbeat' || trigger.triggerType === 'loop'
                ? scheduleSummary(trigger)
                : (trigger.scheduleDescription ?? scheduleSummary(trigger))}
            </span>
          </>
        )
        const action = usesWorkspaceClient &&
          (trigger.triggerType === 'heartbeat' || trigger.triggerType === 'loop') &&
          trigger.canManage &&
          trigger.enabled && (
            <Button
              size="sm"
              variant="ghost"
              className={props.bot ? 'ml-auto h-7 px-2 text-xs' : undefined}
              disabled={pending.has(trigger.id) || Boolean(trigger.proactive?.checkState)}
              onClick={() => void checkNow(trigger)}
            >
              {canRetry(trigger.id) ? t('Retry check') : t('Check now')}
            </Button>
          )
        const details = (
          <>
            {!props.bot && !trigger.proactive?.checkState && (
              <p className="text-[11.5px] leading-4 text-tertiary">{nextRunLabel(trigger)}</p>
            )}
            {trigger.groupRoutineExecutor && groupRoutineBots && (
              <label className="my-1 grid gap-1 text-xs">
                {t('Bot')}
                <select
                  className="rounded-md border border-line-control bg-surface p-1.5"
                  value={trigger.groupRoutineExecutor}
                  disabled={
                    !trigger.canManage || !groupRoutineBots.length || pending.has(trigger.id)
                  }
                  onChange={(event) =>
                    void update(trigger, { groupRoutineExecutor: event.target.value })
                  }
                >
                  {trigger.groupRoutineExecutor !== 'auto' &&
                    !groupRoutineBots.some(
                      (bot) => bot.sessionId === trigger.groupRoutineExecutor,
                    ) && (
                      <option value={trigger.groupRoutineExecutor} disabled>
                        {t('Bot unavailable')}
                      </option>
                    )}
                  {executorOptions}
                </select>
              </label>
            )}
            {trigger.proactive && (
              <div
                className={
                  props.bot ? 'grid min-w-0 gap-3 empty:hidden' : 'my-1 grid gap-1 text-xs'
                }
              >
                <div role="status" className="empty:hidden">
                  {checkStatus(trigger)}
                </div>
                {trigger.canManage && trigger.proactive.draftReview && (
                  <p role="status">
                    {t(
                      'A draft could not be verified. Check Drafts in the connected Gmail account before creating another.',
                    )}
                  </p>
                )}
                {!props.bot &&
                  trigger.canManage &&
                  owner?.chiefName &&
                  currentChatId !== owner.dmChannelId &&
                  (owner.dmChannelId &&
                  onOpenSession &&
                  Boolean(trigger.proactive.delivered) &&
                  trigger.proactive.channelId === owner.dmChannelId &&
                  !trigger.proactive.checkState ? (
                    <button
                      type="button"
                      className="w-fit text-left text-main underline underline-offset-2"
                      onClick={() => onOpenSession(owner.dmChannelId!)}
                    >
                      {t('Open chat with {name}', { name: owner.chiefName })}
                    </button>
                  ) : (
                    <p className="mb-1 text-tertiary">
                      {t('Updates arrive in your private chat with {name}.', {
                        name: owner.chiefName,
                      })}
                    </p>
                  ))}
                <ProactiveWatches
                  compact={props.bot}
                  active={props.active}
                  teamId={teamId}
                  triggerId={trigger.id}
                  canManage={trigger.canManage}
                  enabled={trigger.enabled}
                  mail={trigger.proactive.mail !== false}
                  checkedAt={trigger.lastRunAt}
                  saving={pending.has(trigger.id)}
                  onMailChange={(proactiveMail) => void update(trigger, { proactiveMail })}
                />
                {urgentTopics(trigger).length > 0 && (
                  <div className="mt-1 grid gap-1">
                    {t('Recent urgent alerts')}
                    {urgentTopics(trigger).map((topic) => (
                      <div key={topic.key} className="flex items-center gap-2 text-tertiary">
                        <span className="min-w-0 flex-1 break-words">
                          {topic.summary ?? topic.key}
                        </span>
                        {trigger.canManage && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pending.has(trigger.id)}
                            onClick={() => void markNotUrgent(trigger, topic.key)}
                          >
                            {t('Not urgent')}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {trigger.loopSchedule && (
              <p className="text-xs text-tertiary">
                {trigger.loopSchedule.maxRuns
                  ? t('Runs {count}/{limit}', {
                      count: trigger.loopProgress?.runs ?? 0,
                      limit: trigger.loopSchedule.maxRuns,
                    })
                  : t('Runs {count}', { count: trigger.loopProgress?.runs ?? 0 })}
                {trigger.loopSchedule.selfPaced &&
                  trigger.loopDelaySeconds &&
                  ` · ${t('Current interval {seconds}s', { seconds: trigger.loopDelaySeconds })}`}
              </p>
            )}
            {!props.bot &&
              !trigger.proactive?.checkState &&
              trigger.heartbeatOutcome === 'quiet' &&
              trigger.lastRunAt && (
                <p className="text-xs text-tertiary">
                  {t('No change at {time}', { time: new Date(trigger.lastRunAt).toLocaleString() })}
                </p>
              )}
            {!props.bot &&
              !trigger.proactive?.checkState &&
              trigger.heartbeatOutcome === 'failed' && (
                <p className="text-xs text-tertiary">{t('Last check failed')}</p>
              )}
            {setup && <p className="text-xs text-tertiary">{say('setup')}</p>}
            {!setup && !groupRoutineBots && (
              <ResumeImpact teamId={teamId} trigger={trigger} runtimeId={props.runtimeId} />
            )}
          </>
        )
        const toggle = (
          <>
            {!['condition_met', 'run_limit'].includes(trigger.loopProgress?.reason ?? '') && (
              <Switch
                checked={trigger.enabled}
                label={t('Enable {name}', { name: trigger.name })}
                disabled={setup || !trigger.canManage || pending.has(trigger.id)}
                onChange={(enabled) => void update(trigger, { enabled })}
              />
            )}
          </>
        )

        if (!props.bot)
          return (
            <div key={trigger.id} className="flex items-start gap-3 rounded-xl px-2.5 py-2">
              {icon}
              <div className="min-w-0 flex-1">
                {title}
                {details}
                {action}
              </div>
              {toggle}
            </div>
          )

        return (
          <BotRoutine
            key={trigger.id}
            trigger={trigger}
            routines={routines}
            open={open}
            onExpand={() => setExpanded(open ? undefined : trigger.id)}
            toggle={toggle}
            action={action}
          >
            {details}
          </BotRoutine>
        )
      })}
      {!props.bot && <RoutineForm routines={routines} />}
      {props.routineAction}
    </BotSection>
  )
}
