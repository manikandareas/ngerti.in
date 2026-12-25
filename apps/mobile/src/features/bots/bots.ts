// A Bot's page, making a Bot, and the changes its owner may make.
import { randomUUID } from 'expo-crypto'
import { getLocales } from 'expo-localization'
import { useState } from 'react'

import { ApiError } from '../../api/client'
import { useConversations, useDevices, useRoutines, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'
import { keyOf, teamPath } from '../account/query'
import { botStates, byId, faceOf, isBot } from '../chat/bots'
import { useDecisions } from '../deck/use-decisions'
import { deviceOf, rooms } from '../office/rooms'
import { useGoalRows } from '../work/goals'
import { statusOf, write } from '../work/routines'
import { botRef } from '../work/timeline'

import type { AgentTrigger } from '../../../../web/src/api/agent-trigger-types'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { AgentDevice } from '../../../../web/src/api/device-types'
import type { Api } from '../../api/client'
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
  runtime?: { provider?: string; name: string }
  model?: string
  instructions?: string
  goals: GoalRow[]
  routines: { id: string; title: string; on: boolean; canManage: boolean }[]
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

  if (found) return { provider: found.provider, name: found.local?.agentLabel ?? found.label }

  return row.runtimeLabel ? { provider: row.agentRuntime, name: row.runtimeLabel } : undefined
}

/** The server opens a Bot's desktop for its owner, on a computer whose host can show one. */
const shows = (row: AgentConversation, device: AgentDevice): boolean =>
  row.isOwner !== false &&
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
      .filter(({ targetSessionId }) => botRef(rows, targetSessionId)?.id === botId)
      .map(({ id, name, enabled, canManage }) => ({
        id,
        title: name,
        on: enabled,
        canManage: canManage ?? false,
      })),
    canEdit,
    canArchive: !row.isChiefOfStaff && (canEdit || row.canArchive === true),
    screen: device && shows(row, device) ? { sessionId: botId } : undefined,
  }
}

type ModelConfig = {
  options: { kind: string; currentValue: string; options: { value: string; name: string }[] }[]
}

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
    enabled: conversations.data?.some(({ sessionId, runtimeId }) =>
      Boolean(sessionId === botId && runtimeId),
    ),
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

export type NewBotInput = { name: string; avatar: string; deviceId: string; runtimeId?: string }

/** The agent the Bot starts on: the named one, else a signed-in one of that computer. */
async function runtimeFor(api: Api, teamId: string, { deviceId, runtimeId }: NewBotInput) {
  const { runtimes } = await api.get<{ runtimes: Runtime[] }>(`${teamPath(teamId)}/agent-runtimes`)
  const here = runtimes.filter(
    ({ status, local }) => status === 'active' && local?.deviceId === deviceId,
  )
  const found = runtimeId
    ? here.find(({ id }) => id === runtimeId)
    : (here.find(({ local }) => local?.signedIn === true) ?? here[0])

  // Without one the server would put the Bot on another computer.
  if (!found) throw new ApiError(0, 'no_runtime', 'This computer has no agent to run a Bot')

  return found
}

async function send(input: NewBotInput, key: string): Promise<string> {
  const server = servers.active()

  if (!server) throw new ApiError(0, 'offline', 'There is no server to write to')
  const api = apiFor(server)
  const runtime = await runtimeFor(api, server.teamId, input)
  const { sessionId } = await api.send<{ sessionId: string }>(
    'POST',
    `/agent/bots?teamId=${encodeURIComponent(server.teamId)}`,
    {
      onboarding: true,
      locale: getLocales()[0]?.languageTag,
      title: input.name,
      avatar: input.avatar,
      runtimeId: runtime.id,
      agentRuntime: runtime.provider,
      runtimeLabel: runtime.label,
      timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    key,
  )

  // The Bot exists from here on. Without a chat of its own it is talked to directly.
  const chat = await introduce(api, server.teamId, sessionId).catch(() => sessionId)

  await queryClient.invalidateQueries({ queryKey: list(server) })

  return chat
}

/** The Bot's own chat, where it says hello first, as on the web. */
async function introduce(api: Api, teamId: string, bot: string): Promise<string> {
  const team = `teamId=${encodeURIComponent(teamId)}`
  const { sessionId: chat } = await api.send<{ sessionId: string }>(
    'POST',
    `/agent/channels?${team}`,
    {},
  )

  try {
    await api.send('POST', `/agent/conversations/${chat}/agents?${team}`, { sessionId: bot })
  } catch (error) {
    // The Bot could not join, so nothing is left to talk to in there.
    await api
      .send('PATCH', `/agent/conversations/${chat}/archive?${team}`, { archived: true })
      .catch(() => undefined)
    throw error
  }
  await api
    .send('POST', `/agent/conversations/${encodeURIComponent(bot)}/bot-onboarding?${team}`, {
      channelId: chat,
    })
    .catch(() => undefined)

  return chat
}

/** One form makes one Bot: a second tap gets the first one's answer. Gives the chat to open. */
export function botMaker(): (input: NewBotInput) => Promise<string> {
  // shortcut: this server does not read the key on `/agent/bots`, so a retry after a lost
  // reply can make a second Bot; it needs a server-side request id.
  const key = randomUUID()
  let made: Promise<string> | undefined

  return (input) => {
    made ??= send(input, key).catch((error: unknown) => {
      made = undefined
      throw error
    })

    return made
  }
}

export const useCreateBot = () => useState(botMaker)[0]
