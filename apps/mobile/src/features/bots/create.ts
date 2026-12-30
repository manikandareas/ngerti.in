import { randomUUID } from 'expo-crypto'
import { getLocales } from 'expo-localization'
import { useState } from 'react'

import { ApiError } from '../../api/client'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'
import { botAccounts } from '../account/computers'
import { teamPath } from '../account/query'

import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'
import type { Runtime } from '../account/computers'

export type NewBotInput = {
  name: string
  avatar: string
  deviceId: string
  runtimeId?: string
  providerConnectionId?: string
}

/** The agent the Bot starts on: the named one, else a signed-in one, if the server lets it chat. */
async function runtimeFor(
  api: Api,
  teamId: string,
  { deviceId, runtimeId, providerConnectionId }: NewBotInput,
) {
  const { runtimes } = await api.get<{ runtimes: Runtime[] }>(`${teamPath(teamId)}/agent-runtimes`)
  const here = runtimes.filter(
    (runtime) =>
      runtime.status === 'active' &&
      runtime.local?.deviceId === deviceId &&
      botAccounts(runtime).some((account) => account.providerConnectionId === providerConnectionId),
  )
  const found = runtimeId
    ? here.find(({ id }) => id === runtimeId)
    : (here.find(({ local }) => local?.signedIn === true) ?? here[0])

  // Without one the server would put the Bot on another computer.
  if (!found) throw new ApiError(0, 'no_runtime', 'This computer has no agent to run a Bot')

  return found
}

function checkScope(server: Server | null): asserts server is Server {
  if (!server || servers.active() !== server || !servers.signedIn(server.id))
    throw new ApiError(0, 'offline', 'The active server changed')
}

/** Resolve the runtime once. A retry must send exactly the request the server may have saved. */
async function prepare(input: NewBotInput, server: Server) {
  const api = apiFor(server)
  const runtime = await runtimeFor(api, server.teamId, input)
  const key = randomUUID()
  const body = {
    onboarding: true,
    locale: getLocales()[0].languageTag,
    title: input.name,
    avatar: input.avatar,
    runtimeId: runtime.id,
    ...(input.providerConnectionId ? { providerConnectionId: input.providerConnectionId } : {}),
    agentRuntime: runtime.provider,
    runtimeLabel: runtime.label,
    timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
  }

  return async () => {
    checkScope(server)
    try {
      const { sessionId } = await api.send<{ sessionId: string }>(
        'POST',
        `/agent/bots?teamId=${encodeURIComponent(server.teamId)}`,
        body,
        key,
      )

      checkScope(server)

      // Without a chat of its own the Bot can still be talked to directly.
      return await introduce(api, server.teamId, sessionId).catch(() => sessionId)
    } finally {
      // A lost response may still have created the Bot.
      await queryClient.invalidateQueries({
        queryKey: keys.conversations(server.id, server.teamId),
      })
    }
  }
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
  const server = servers.active()
  let prepared: { form: string; send: () => Promise<string> } | undefined
  let made: Promise<string> | undefined

  async function create(input: NewBotInput) {
    checkScope(server)
    const { name, avatar, deviceId, runtimeId } = input
    const form = JSON.stringify([name, avatar, deviceId, runtimeId, input.providerConnectionId])

    if (form !== prepared?.form) prepared = { form, send: await prepare(input, server) }
    const chat = await prepared.send()

    checkScope(server)

    return chat
  }

  return (input) => {
    made ??= create({ ...input }).catch((error: unknown) => {
      made = undefined
      throw error
    })

    return made
  }
}

export const useCreateBot = () => useState(botMaker)[0]
