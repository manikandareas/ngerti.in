import { botStates, faceOf, isBot } from '../chat/bots'

import type { RoomBot, RoomComputer } from './room'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { AgentDevice } from '../../../../web/src/api/device-types'

const DESKS = 3
const SEGMENT = /^[A-Za-z0-9-]{1,128}$/

/** Bots that run on no computer this person can see. */
export const ELSEWHERE = 'elsewhere'

export type RoomView = RoomComputer & {
  /** At most as many as there are desks. */
  bots: RoomBot[]
  total: number
  working: number
  lastSeenAt?: string
}

/** The computer in `local_<user>_<computer>[_<agent>[_<instance>]]`, as the server writes it. */
export function deviceOf(runtimeId: string | undefined): string | undefined {
  if (!runtimeId?.startsWith('local_')) return undefined
  const [user, device, , , ...rest] = runtimeId.slice('local_'.length).split('_')

  return user && device && !rest.length && SEGMENT.test(user) && SEGMENT.test(device)
    ? device
    : undefined
}

function computer(device: AgentDevice): Omit<RoomView, 'bots' | 'total' | 'working'> {
  const { box } = device
  const asleep = box?.state === 'paused' || box?.state === 'error'
  const awake = box ? box.state === 'running' : device.online

  return {
    id: device.deviceId,
    name: device.label,
    kind: device.ref?.kind === 'vps_org' ? 'cloud' : box ? 'server' : 'study',
    power: awake ? 'on' : box && !asleep ? 'waking' : 'off',
    canWake: asleep && (device.access === 'manage' || device.access === 'owner'),
    lastSeenAt: device.lastSeenAt,
  }
}

const RANK = { working: 0, asks: 1, idle: 2 }

/** `asking` holds the conversations with a decision that waits. */
export function rooms(
  devices: readonly AgentDevice[],
  conversations: readonly AgentConversation[],
  asking: ReadonlySet<string>,
): RoomView[] {
  const states = botStates(conversations, asking)
  const seats = conversations
    .filter((row) => isBot(row) && !row.archivedAt)
    .map((row) => ({
      at: deviceOf(row.runtimeId),
      last: Date.parse(row.lastActiveAt),
      bot: {
        id: row.sessionId,
        name: row.title,
        of: faceOf(row),
        state: states.get(row.sessionId) ?? ('idle' as const),
      },
    }))
    .sort((a, b) => RANK[a.bot.state] - RANK[b.bot.state] || b.last - a.last)
  const crew = (mine: typeof seats) => ({
    bots: mine.slice(0, DESKS).map(({ bot }) => bot),
    total: mine.length,
    working: mine.filter(({ bot }) => bot.state === 'working').length,
  })
  const known = new Set(devices.map(({ deviceId }) => deviceId))
  const others = seats.filter(({ at }) => !at || !known.has(at))
  const views = devices.map((device) => ({
    ...computer(device),
    ...crew(seats.filter(({ at }) => at === device.deviceId)),
  }))

  if (!others.length) return views

  return [
    ...views,
    {
      id: ELSEWHERE,
      name: '',
      kind: 'cloud',
      power: 'on',
      canWake: false,
      ...crew(others),
    },
  ]
}
