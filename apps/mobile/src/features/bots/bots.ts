// A Bot's page and the changes its owner may make.
import { useConversations, useDevices, useRoutines, useTeamQuery } from '../../api/hooks'
import { keys } from '../../api/queries'
import { copy } from '../../copy'
import { keyOf, teamPath } from '../account/query'
import { botStates, byId, faceOf, isBot } from '../chat/bots'
import { useDecisions } from '../deck/use-decisions'
import { deviceOf, rooms } from '../office/rooms'
import { useGoalRows } from '../work/goals'
import { statusOf, write } from '../work/routines'
import { scheduleOf, routineBot } from '../work/timeline'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { AgentDevice } from '../../../../web/src/api/device-types'
import type { Server } from '../../api/servers'
import type { FaceOf } from '../../kit/face'
import type { Runtime } from '../account/computers'
import type { BotState } from '../chat/bots'
import type { RoomKind } from '../office/scene'
import type { GoalRow } from '../work/goals'

export type BotPage = {
  id: string
  name: string
  face: FaceOf
  state: BotState
  computer?: { name: string; kind: RoomKind; awake: boolean }
  runtime?: { provider?: string; name: string; account?: string }
  model?: string
  instructions?: string
  goals: GoalRow[]
  routines: { schedule?: string; id: string; title: string; on: boolean; canManage: boolean }[]
  canEdit: boolean
  canArchive: boolean
  /** The desktop to open with `/remote?session=`. */
  screen?: { sessionId: string }
}

type Sources = {
  conversations: readonly AgentConversation[]
  devices: readonly AgentDevice[]
  runtimes: readonly Runtime[]
  routines: readonly AgentTrigger[]
  goals: readonly GoalRow[]
  asking: ReadonlySet<string>
  model?: string
}

function runtimeOf(row: AgentConversation, runtimes: readonly Runtime[]): BotPage['runtime'] {
  const found = runtimes.find(({ id }) => id === row.runtimeId)

  if (found) {
    const key = found.chat?.keys?.find((k) => k.connectionId === row.providerConnectionId)
    const account = row.providerConnectionId
      ? key && !key.blocked
        ? key.label
        : copy().mobile.missingAccount
      : found.local?.accountLabel

    return {
      provider: found.provider,
      name: found.local?.agentLabel ?? found.label,
      ...(account && { account }),
    }
  }

  return row.runtimeLabel ? { provider: row.agentRuntime, name: row.runtimeLabel } : undefined
}

/** The server opens a Bot's desktop for its owner, on a computer whose host can show one. */
const shows = (row: AgentConversation, device: AgentDevice): boolean =>
  row.isOwner !== false &&
  device.mode !== 'bridge' &&
  (Boolean(device.desktopRuntimeId) ||
    row.runtimeState?.canOpenDesktop === true ||
    Boolean(device.desktops?.some(({ sessionId }) => sessionId === row.sessionId)))

export function botPage(botId: string, from: Sources): BotPage | undefined {
  const rows = byId(from.conversations)
  const row = rows.get(botId)

  if (!row || !isBot(row)) return undefined
  const at = deviceOf(row.runtimeId)
  const device = from.devices.find(({ deviceId }) => deviceId === at)
  const room = device && rooms([device], [], new Set())[0]
  const canEdit = row.isOwner !== false

  return {
    id: botId,
    name: row.title,
    face: faceOf(row),
    state: botStates(from.conversations, from.asking).get(botId) ?? 'idle',
    computer: room && { name: room.name, kind: room.kind, awake: room.power === 'on' },
    runtime: runtimeOf(row, from.runtimes),
    model: from.model,
    instructions: row.instructions,
    goals: from.goals.filter(({ bot }) => bot?.id === botId),
    routines: from.routines
      .filter((routine) => routineBot(rows, routine)?.id === botId)
      .map((routine) => {
        const schedule = scheduleOf(routine)

        return {
          id: routine.id,
          title: routine.name,
          on: routine.enabled,
          ...(schedule && { schedule }),
          canManage: routine.canManage ?? false,
        }
      }),
    canEdit,
    canArchive: !row.isChiefOfStaff && (canEdit || row.canArchive === true),
    screen: device && shows(row, device) ? { sessionId: botId } : undefined,
  }
}

type ModelConfig = import('../../../../web/src/api/session-config-types').SessionConfigState

function modelName(config: ModelConfig | undefined): string | undefined {
  const model = config?.options.find(({ kind }) => kind === 'model')
  const chosen = model?.options.find(({ value }) => value === model.currentValue)

  if (chosen) return chosen.name

  return model?.currentValue === '' ? undefined : model?.currentValue
}

export function useBotPage(botId: string) {
  const conversations = useConversations()
  const devices = useDevices()
  const routines = useRoutines()
  const goals = useGoalRows()
  const { waiting } = useDecisions()
  const runtimes = useTeamQuery({
    key: keyOf('runtimes'),
    read: async (api, teamId) =>
      (await api.get<{ runtimes: Runtime[] }>(`${teamPath(teamId)}/agent-runtimes`)).runtimes,
  })
  const model = useTeamQuery({
    key: keyOf('model', botId),
    read: (api, teamId) =>
      api.get<ModelConfig>(`/agent/conversations/${encodeURIComponent(botId)}/model-config`, {
        teamId,
      }),
    enabled:
      conversations.data?.some(({ sessionId, runtimeId }) =>
        Boolean(sessionId === botId && runtimeId),
      ) ?? false,
  })
  const bot = botPage(botId, {
    conversations: conversations.data ?? [],
    devices: devices.data ?? [],
    runtimes: runtimes.data ?? [],
    routines: routines.data ?? [],
    goals: goals.goals,
    asking: new Set(waiting.map(({ sessionId }) => sessionId)),
    model: modelName(model.data),
  })
  const refetch = (): Promise<unknown> =>
    Promise.all([
      conversations.refetch(),
      devices.refetch(),
      routines.refetch(),
      goals.refresh(),
      runtimes.refetch(),
      // A query that waits cannot be asked for again.
      model.data === undefined ? undefined : model.refetch(),
    ])

  return { status: statusOf(conversations), bot, refetch }
}

const list = ({ id, teamId }: Server) => keys.conversations(id, teamId)

/** One change to a Bot. Gives the failure's code. */
const change = (botId: string, part: string, body: object): Promise<string | undefined> =>
  write(list, (api, teamId) =>
    api.send(
      'PATCH',
      `/agent/conversations/${encodeURIComponent(botId)}/${part}?teamId=${encodeURIComponent(teamId)}`,
      body,
    ),
  )

export const renameBot = (id: string, title: string) => change(id, 'title', { title })
export const setFace = (id: string, avatar: string) => change(id, 'avatar', { avatar })
export const setInstructions = (id: string, instructions: string) =>
  change(id, 'bot-instructions', { instructions })
export const archiveBot = (id: string) => change(id, 'archive', { archived: true })
