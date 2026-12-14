import { Clock, Repeat } from 'lucide-react'
import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { TEAM } from '../fixtures'
import type { AgentTrigger, ChannelAgent } from '../../api'
import { Row, Section } from '../../components/secondary-sidebar/rows'
import { fromNow } from '../../components/secondary-sidebar/rowLabels'

import { useRoutines } from './useGoals.ts'

/* ---------- Routines ---------- */

function every(seconds = 0) {
  return seconds >= 3600 ? `Every ${seconds / 3600} h` : `Every ${Math.round(seconds / 60)} min`
}

/** Which of a Group Chat's Bots runs a routine: one by name, or whichever is free. */
function runBy(executor: string | undefined, members: ChannelAgent[]) {
  if (!executor) return ''
  if (executor === 'auto') return 'Run by any Bot'

  return `Run by ${members.find((bot) => bot.sessionId === executor)?.title ?? 'a removed Bot'}`
}

function schedule(trigger: AgentTrigger) {
  if (trigger.triggerType === 'heartbeat') return every(trigger.heartbeatIntervalSeconds)
  if (trigger.loopSchedule) return every(trigger.loopSchedule.intervalSeconds)

  return trigger.scheduleDescription ?? trigger.cronExpression ?? trigger.triggerType
}

/** `members`: a Group Chat's Bots, one of which runs each routine. */
export function RoutineSection({
  sessionId,
  members,
}: {
  sessionId: string
  members?: ChannelAgent[]
}) {
  const { data = [], refetch } = useRoutines(sessionId)

  async function setEnabled(trigger: AgentTrigger, enabled: boolean) {
    try {
      await api.agentUpdateTrigger(trigger.id, { enabled }, TEAM)
      await refetch()
    } catch (error) {
      toast.apiError('Could not update the routine', error)
    }
  }

  if (!data.length) return null

  return (
    <Section id="routine" title="Routines" count={data.filter((each) => each.enabled).length}>
      <ul>
        {data.map((trigger) => {
          const loop = trigger.loopSchedule

          return (
            <Row
              key={trigger.id}
              icon={loop ? <Repeat /> : <Clock />}
              title={trigger.name}
              muted={!trigger.enabled}
              note={[
                schedule(trigger),
                trigger.enabled && trigger.nextRunAt && `next ${fromNow(trigger.nextRunAt)}`,
                loop?.maxRuns && `${trigger.loopProgress?.runs ?? 0} of ${loop.maxRuns} runs`,
                members && runBy(trigger.groupRoutineExecutor, members),
              ]
                .filter(Boolean)
                .join(' · ')}
              end={
                <Switch
                  checked={trigger.enabled}
                  onChange={(on) => void setEnabled(trigger, on)}
                  label={trigger.name}
                />
              }
            />
          )
        })}
      </ul>
    </Section>
  )
}
