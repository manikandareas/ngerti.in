// This person's Goals, and stopping, pausing or resuming one.
import { useCallback, useMemo } from 'react'

import { useConversations, useGoals, useSession } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { byId, chatWith } from '../chat/bots'
import { useDecisions } from '../deck/use-decisions'

import { statusOf, write } from './routines'
import { botRef } from './timeline'

import type { BotRef } from './timeline'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { Goal } from '../../api/hooks'
import type { Server } from '../../api/servers'
import type { Decision } from '../deck/decisions'

/** A group's Goal also names the Bot that coordinates it. */
type Listed = Goal & { coordinatorId?: string }

export type GoalRow = {
  scope?: Server
  id: string
  /** The conversation that holds it. */
  sessionId: string
  revision: number
  title: string
  progress?: string
  fraction?: number
  bot?: BotRef
  state: 'running' | 'waiting' | 'blocked' | 'checking' | 'paused' | 'stopped' | 'done'
  nextCheckAt?: number
  /** The waiting decision to open with `/deck?key=`, when a blocked Goal has one. */
  decisionKey?: string
}

const WORK = {
  ready: 'running',
  waiting: 'waiting',
  blocked: 'blocked',
  completion_pending: 'checking',
} as const

function stateOf({ state, workState }: Goal): GoalRow['state'] {
  if (state === 'active') return WORK[workState]

  return state === 'completed' ? 'done' : state
}

// Only an explicit count can supply a meter. Other progress stays plain text.
function fractionOf(progress: string) {
  const match = /^(\d+) (?:dari|of) (\d+)(?: [^\d]+)?$/i.exec(progress.trim())

  if (!match) return undefined
  const done = Number(match[1])
  const total = Number(match[2])

  return Number.isSafeInteger(total) && total > 0 && done <= total ? done / total : undefined
}

export function goalRows(
  goals: readonly Listed[],
  conversations: readonly AgentConversation[],
  decisions: readonly Decision[],
  scope?: Server,
): GoalRow[] {
  const rows = byId(conversations)

  return goals.map((goal) => {
    const state = stateOf(goal)
    const at = goal.coordinatorId ?? goal.sessionId
    // A coordinator can have questions in several groups and its own chat at once.
    const chat = goal.coordinatorId ? goal.sessionId : chatWith(goal.sessionId, conversations)
    const asksHere = ({ sessionId, request }: Decision) =>
      request?.channelId
        ? request.channelId === chat && (sessionId === at || sessionId === goal.sessionId)
        : sessionId === goal.sessionId || sessionId === chat

    return {
      scope,
      id: goal.id,
      sessionId: goal.sessionId,
      revision: goal.revision,
      title: goal.title,
      progress: goal.progress,
      fraction: fractionOf(goal.progress ?? ''),
      bot: botRef(rows, at),
      state,
      nextCheckAt: goal.nextRunAt ? Date.parse(goal.nextRunAt) : undefined,
      decisionKey: state === 'blocked' ? decisions.find(asksHere)?.key : undefined,
    }
  })
}

type Held = Pick<GoalRow, 'id' | 'sessionId' | 'revision' | 'scope'>

/** Gives the failure's code: `goal_changed` when someone else was first. */
const control = (goal: Held, state: 'active' | 'paused' | 'stopped'): Promise<string | undefined> =>
  write(
    ({ id, teamId }) => keys.goals(id, teamId),
    async (api, teamId, server) => {
      const updated = await api.send<Omit<Listed, 'sessionId'>>(
        'PATCH',
        `/agent/conversations/${encodeURIComponent(goal.sessionId)}/goals/${encodeURIComponent(goal.id)}?teamId=${encodeURIComponent(teamId)}`,
        { expected_revision: goal.revision, state },
      )

      queryClient.setQueryData<Listed[]>(keys.goals(server.id, teamId), (rows) =>
        rows?.map((one) =>
          one.id === updated.id && one.revision <= updated.revision
            ? { ...updated, sessionId: one.sessionId }
            : one,
        ),
      )
    },
    goal.scope,
  )

export const stopGoal = (goal: Held) => control(goal, 'stopped')
export const pauseGoal = (goal: Held) => control(goal, 'paused')
export const resumeGoal = (goal: Held) => control(goal, 'active')

export function useGoalRows() {
  const scope = useSession()?.server
  const read = useGoals()
  const conversations = useConversations().data
  const { waiting } = useDecisions()
  const goals = useMemo(
    () => goalRows(read.data ?? [], conversations ?? [], waiting, scope),
    [read.data, conversations, waiting, scope],
  )
  const { refetch } = read
  const refresh = useCallback((): Promise<unknown> => refetch(), [refetch])

  return { goals, status: statusOf(read), refresh }
}
