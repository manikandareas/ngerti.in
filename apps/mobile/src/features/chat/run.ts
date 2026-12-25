// Who works in a chat now, and what the runtime says about it.
import { isRunning } from './bots'
import { stepsOf } from './steps'

import type { Turn } from './turns'
import type { Run, Step } from './types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { RuntimeExecution } from '../../../../web/src/lib/runtimeExecution'
import type { FaceOf } from '../../kit/face'

type Agent = { id: string; name: string; face: FaceOf }

const ENDED: Partial<Record<string, Step['state']>> = {
  completed: 'done',
  failed: 'failed',
  cancelled: 'failed',
}

/** The steps that wait for a person's approval, by id. */
const held = (state?: RuntimeExecution): Set<string | undefined> =>
  new Set(state?.requests?.filter(({ kind }) => kind === 'agent-permission').map(({ ref }) => ref))

// A tool's title can hold its whole command, so only its kind is told.
const stepsNow = (state?: RuntimeExecution): Step[] =>
  (state?.tools ?? []).map(({ id, kind = 'other', status = '' }) => ({
    id,
    kind,
    state: ENDED[status] ?? 'running',
  }))

function startOf({ activeRun }: AgentConversation): number | undefined {
  const raw = activeRun?.startedAt ?? ''

  return (/^\d+$/.test(raw) ? Number(raw) : Date.parse(raw)) || undefined
}

/** `channel`: only what was asked there counts. */
function runOf(
  row: AgentConversation,
  { name, face }: Agent,
  {
    state = row.runtimeState,
    steps,
    channel,
  }: {
    state?: RuntimeExecution
    steps: Step[]
    channel?: string
  },
): Run {
  const waits = held(state)
  const allows = (action: 'cancel' | 'steer') =>
    !row.readOnly && state?.schemaVersion === 2 && state.actions?.[action] === true

  return {
    sessionId: row.sessionId,
    name,
    face,
    startedAt: startOf(row),
    steps: steps.filter(({ id }) => !waits.has(id)),
    asks:
      waits.size > 0 ||
      (row.inputRequests ?? []).some(
        ({ status, channelId }) => status === 'open' && (!channel || channelId === channel),
      ),
    canStop: allows('cancel') || (!row.readOnly && Boolean(row.activeRun)),
    canSteer: allows('steer'),
  }
}

/** The Bots at work in a chat: with one, whatever it does; in a group, who answers there. */
export const channelRuns = (
  { id, bot, agents }: { id: string; bot?: string; agents: readonly Agent[] },
  rows: ReadonlyMap<string, AgentConversation>,
): Run[] =>
  agents.flatMap((agent) => {
    const row = rows.get(agent.id)
    const alone = agent.id === bot

    if (!row || !isRunning(row)) return []
    if (!alone && !row.runtimeState?.channelIds?.includes(id)) return []

    return [
      runOf(row, agent, { steps: stepsNow(row.runtimeState), channel: alone ? undefined : id }),
    ]
  })

/** The reply that runs in a Task. `turn` is what this phone hears of it. */
export function taskRun(row: AgentConversation, agent: Agent, turn?: Turn): Run | undefined {
  if (turn && !turn.ended) {
    const run = runOf(row, agent, {
      state: turn.runtime,
      steps: turn.messages.flatMap(({ parts }) => stepsOf(parts)),
    })

    return { ...run, canStop: !row.readOnly }
  }
  // The list may name a reply that has just ended here.
  if (!isRunning(row) || (turn && row.activeRun?.streamId === turn.streamId)) return undefined

  return runOf(row, agent, { steps: stepsNow(row.runtimeState) })
}
