import { beforeEach, describe, expect, test } from 'bun:test'

import { recordLiveActivityState, registerLiveActivityToken } from './live-activities'
import {
  liveActivityCard,
  liveActivityPhase,
  liveActivityState,
  liveActivityStep,
} from './live-activity-card'
import { LIVE_ACTIVITY_DISMISS_S, LIVE_ACTIVITY_RETRY_MS } from './live-activity-delivery'
import { advanceLiveActivity } from './live-activity-store'

import type { ApnsRequest, ApnsResponse } from './apns'
import type { PendingLiveActivityRow, PushDevice } from './devices'
import type { FcmResponse } from './fcm'
import type { LiveActivityDeps } from './live-activity-delivery'
import type {
  LiveActivityPhase,
  LiveActivitySession,
  LiveActivityStep,
  LiveActivityStore,
  LiveActivityToken,
} from './live-activity-store'
import type { PushConversation } from './notification-identity'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

let sessions: Map<string, LiveActivitySession>
let sent: ApnsRequest[]
let responses: Record<string, ApnsResponse | Error>
let scheduled: { work: () => void; delayMs: number }[]
let clock: number
let time: number
let androidSent: { project: string; token: string; card: string }[]
let androidResponses: Record<string, FcmResponse | Error>
let removedDevices: string[]
let conversations: Record<string, PushConversation>
let devices: Record<string, PushDevice[]>
let starts: Map<string, { pending: PendingLiveActivityRow[] }>

const token = (name: string): LiveActivityToken => ({
  token: name,
  deviceId: 'viewer-phone',
  authSessionId: 'current',
  userId: 'viewer',
  environment: 'production',
})
const row = (title: string) => ({ teamId: 'team-1', title })
const tokensOf = (sessionId: string) => sessions.get(sessionId)?.tokens.map((t) => t.token) ?? []
const copy = (s: LiveActivitySession) => ({ ...s, tokens: [...s.tokens] })

type CardRow = [string, string, LiveActivityPhase, LiveActivityStep?]
const server = 'https://office.example'
const cardOf = (rows: CardRow[], active: number, more = 0, accountId = 'viewer') => ({
  server,
  accountId,
  sessions: rows.map(([id, title, phase, activity = 'think']) => ({
    id,
    teamId: 'team-1',
    title,
    phase,
    activity,
    // A session registered before its run reported a phase has no start time.
    ...(sessions.get(id)?.startedAt ? { startedAt: 100 } : {}),
  })),
  more,
  active,
})
const card = (...args: Parameters<typeof cardOf>) => ({
  name: 'TurnActivity',
  props: JSON.stringify(cardOf(...args)),
})
const runtime = (
  state: SessionExecutionState['state'],
  extra: Partial<SessionExecutionState> = {},
) => ({ schemaVersion: 2, state, ...extra }) as SessionExecutionState
const RUNNING = runtime('active', { phase: 'running_tools' })
const using = (kind: string, title?: string) =>
  runtime('active', {
    phase: 'running_tools',
    tools: [{ id: 't', kind, status: 'in_progress', ...(title ? { title } : {}) }],
  })
const APPROVAL = runtime('active', {
  phase: 'waiting_for_input',
  requests: [{ waitId: 'w', kind: 'agent-permission', createdAt: 1 }],
})
const IDLE = runtime('idle', { phase: 'idle' })
const record = (sessionId: string, state: SessionExecutionState) =>
  recordLiveActivityState(deps, sessionId, state)
const contentOf = (deviceToken: string) =>
  (sent.findLast((r) => r.deviceToken === deviceToken)?.payload as { aps: Record<string, unknown> })
    .aps

const propsOf = (deviceToken: string) =>
  JSON.parse((contentOf(deviceToken)['content-state'] as { props: string }).props) as ReturnType<
    typeof liveActivityCard
  >

// Mirrors the Mongo store; newer writes sort first.
const store: LiveActivityStore = {
  async advance(sessionId, next, now) {
    const current = sessions.get(sessionId)
    const change = advanceLiveActivity(current ?? null, next, now)

    if (!change) return null
    const session = {
      ...(current ?? { sessionId, tokens: [], updatedAt: new Date(0) }),
      ...change.set,
      ...(change.set.updatedAt ? { updatedAt: new Date(++clock) } : {}),
    }

    sessions.set(sessionId, session)

    return change.send && { session: copy(session), send: change.send }
  },
  async addToken(sessionId, added, cardRow) {
    const current = sessions.get(sessionId) ?? { sessionId, tokens: [], updatedAt: new Date(0) }
    const next = {
      ...current,
      ...cardRow,
      tokens: [
        ...current.tokens.filter((t) => t.token !== added.token),
        { ...added, registeredAt: added.registeredAt ?? new Date(100_000) },
      ],
      updatedAt: new Date(++clock),
    }

    sessions.set(sessionId, next)

    return copy(next)
  },
  async removeToken(removed, until) {
    for (const s of sessions.values()) {
      if (!until || s.updatedAt <= until) s.tokens = s.tokens.filter((t) => t.token !== removed)
    }
  },
  async get(sessionId) {
    const current = sessions.get(sessionId)

    return current ? copy(current) : null
  },
  async forToken(listed) {
    return [...sessions.values()]
      .filter((s) => s.tokens.some((t) => t.token === listed))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
      .map(copy)
  },
  async tokensForUser(userId) {
    const tokens = [...sessions.values()]
      .flatMap((s) => s.tokens)
      .filter((t) => t.userId === userId)

    return [...new Map(tokens.map((t) => [t.token, t])).values()]
  },
}

const deps: LiveActivityDeps = {
  server,
  clearStart: async () => {},
  credentials: () => ({
    keyId: 'K',
    teamId: 'T',
    bundleId: 'ai.ngertiin.ios',
    privateKey: 'unused',
    environment: 'production',
  }),
  liveActivities: store,
  send: async (_credentials, request) => {
    sent.push(request)
    const response = responses[request.deviceToken]

    if (response instanceof Error) throw response

    return response ?? { status: 200 }
  },
  conversation: async (sessionId) => conversations[sessionId] ?? null,
  canRead: async (_conversation, userId) => userId !== 'outsider',
  fcmProject: () => 'ngertiin-fcm',
  sendActivity: async (project, deviceToken, json) => {
    androidSent.push({ project, token: deviceToken, card: json })
    const response = androidResponses[deviceToken]

    if (response instanceof Error) throw response

    return response ?? { status: 200, deadToken: false }
  },
  devices: async (userId) => devices[userId] ?? [],
  removeDevice: async (removed) => {
    removedDevices.push(removed)
  },
  startCard: async (userId, deviceId, pending) => {
    const key = `${userId}/${deviceId}`
    const current = starts.get(key)

    if (!current) {
      starts.set(key, { pending: [pending] })

      return true
    }
    if (!current.pending.some((p) => p.sessionId === pending.sessionId))
      current.pending.push(pending)

    return false
  },
  pendingRows: async (userId, deviceId) => {
    const key = `${userId}/${deviceId}`
    const pending = starts.get(key)?.pending ?? []

    starts.delete(key)

    return pending
  },
  now: () => time,
  schedule: (work, delayMs) => {
    scheduled.push({ work, delayMs })
  },
}

async function runScheduled() {
  const pending = scheduled

  scheduled = []
  for (const { work } of pending) work()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(async () => {
  sessions = new Map()
  sent = []
  responses = {}
  scheduled = []
  clock = 0
  time = 100_000
  androidSent = []
  androidResponses = {}
  removedDevices = []
  conversations = {}
  for (const id of ['session-1', 'session-2', 'session-3', 'session-4', 'a', 'b', 'c', 'd'])
    conversations[id] = {
      userId: 'viewer',
      teamId: 'team-1',
      title: ['One', 'Two', 'Three', 'Four'][Number(id.split('-')[1]) - 1] ?? id,
    }
  devices = {
    viewer: [
      {
        userId: 'viewer',
        authSessionId: 'current',
        token: 'phone',
        deviceId: 'viewer-phone',
        platform: 'ios',
        environment: 'production',
        createdAt: new Date(0),
        updatedAt: new Date(0),
      },
    ],
  }
  starts = new Map()
  await store.addToken('session-1', token('la-1'), row('One'))
  await store.addToken('session-1', token('la-2'), row('One'))
  await store.addToken('session-2', token('la-other'), row('Two'))
})

describe('liveActivityPhase', () => {
  test('is the status the app shows for the runtime state', () => {
    expect(liveActivityPhase(RUNNING)).toBe('running')
    expect(liveActivityPhase(runtime('active', { phase: 'resume_pending' }))).toBe('running')
    expect(liveActivityPhase(runtime('idle', { phase: 'background_tools' }))).toBe('running')
    expect(liveActivityPhase(APPROVAL)).toBe('approval')
    expect(liveActivityPhase(runtime('active', { phase: 'resume_disconnected' }))).toBe('stopped')
    for (const phase of ['idle', 'failed', 'cancelled']) {
      expect(liveActivityPhase(runtime('idle', { phase }))).toBe('done')
    }
    expect(liveActivityPhase(runtime('dormant'))).toBe('done')
  })

  test('an unreachable or unreadable runtime is unavailable', () => {
    expect(liveActivityPhase(runtime('disconnected'))).toBe('unavailable')
    expect(liveActivityPhase(runtime('unsupported'))).toBe('unavailable')
    expect(liveActivityPhase({ state: 'idle' })).toBe('unavailable')
  })
})

describe('Live Activity state', () => {
  test('the lock screen learns the kind of work, never its title', () => {
    const state = runtime('active', {
      tools: [
        { id: '1', kind: 'read', status: 'completed' },
        { id: '2', kind: 'execute', status: 'in_progress', title: 'rm -rf build && deploy' },
      ],
    })

    expect(liveActivityStep(state)).toBe('execute')
    expect(liveActivityStep({ ...state, tools: [] })).toBe('think')
    expect(liveActivityStep(using('switch_mode'))).toBe('other')
    expect(
      liveActivityStep({ ...state, tools: [{ id: '3', status: 'pending', title: 'secret' }] }),
    ).toBe('other')
  })

  test('the state has the shape expo-widgets reads', () => {
    const state = liveActivityState(
      liveActivityCard([
        {
          sessionId: 's',
          teamId: 't',
          title: 'Rilis',
          phase: 'running',
          step: 'edit',
          startedAt: new Date(1_000),
          tokens: [],
          updatedAt: new Date(),
        },
      ]),
    )

    expect(state.name).toBe('TurnActivity')
    expect(JSON.parse(state.props)).toEqual({
      sessions: [
        { id: 's', teamId: 't', title: 'Rilis', phase: 'running', activity: 'edit', startedAt: 1 },
      ],
      more: 0,
      active: 1,
    })
  })

  test('the longest card fits a push, with a face on its first row only', () => {
    const rows = ['a', 'b', 'c', 'd'].map((id) => ({
      sessionId: id.repeat(128),
      teamId: 't'.repeat(64),
      title: '"👩'.repeat(200),
      phase: 'unavailable' as const,
      step: 'execute' as const,
      startedAt: new Date(1_798_096_931_000),
      avatar: '01-vermeer-girl',
      tokens: [],
      updatedAt: new Date(),
    }))
    const built = liveActivityCard(rows, { server, accountId: 'a'.repeat(64) })
    const aps = {
      timestamp: 1_798_096_931,
      event: 'end',
      'content-state': liveActivityState(built),
      'dismissal-date': 1_798_096_931,
    }

    expect(built.sessions.map((s) => 'face' in s)).toEqual([true, false, false])
    expect(Buffer.byteLength(JSON.stringify({ aps }))).toBeLessThan(4_096)
  })

  test('a run keeps its start time through an approval and gets a new one after it ends', () => {
    const at = (ms: number) => new Date(ms)
    const step = 'think' as const
    let session: LiveActivitySession = { sessionId: 's', tokens: [], updatedAt: at(0) }
    const move = (phase: LiveActivityPhase, ms: number) => {
      session = { ...session, ...advanceLiveActivity(session, { phase, step }, at(ms))?.set }

      return session.startedAt?.getTime()
    }

    expect(move('running', 1)).toBe(1)
    expect(move('approval', 2)).toBe(1)
    expect(move('unavailable', 3)).toBe(1)
    expect(move('running', 4)).toBe(1)
    expect(move('done', 5)).toBe(1)
    expect(move('running', 6)).toBe(6)
  })
})

describe('Live Activity steps', () => {
  beforeEach(async () => {
    await record('session-1', RUNNING)
    sent = []
  })

  test('a new step waits its turn, then only the newest is sent, quietly', async () => {
    time += 5_000
    await record('session-1', using('read'))
    await record('session-1', using('execute', 'rm -rf /secret'))
    expect(sent).toEqual([])
    expect(scheduled.map((s) => s.delayMs)).toEqual([10_000])

    time += 10_000
    await runScheduled()
    expect(sent.map((r) => [r.deviceToken, r.priority])).toEqual([
      ['la-1', 5],
      ['la-2', 5],
    ])
    expect(propsOf('la-1').sessions[0]?.activity).toBe('execute')
    expect(JSON.stringify(sent)).not.toContain('secret')
    expect(scheduled).toEqual([])
  })

  test('a step after the window goes at once; the same step is not sent again', async () => {
    time += 15_000
    await record('session-1', using('read'))
    time += 15_000
    await record('session-1', using('read'))

    expect(sent.map((r) => r.deviceToken)).toEqual(['la-1', 'la-2'])
    expect(scheduled).toEqual([])
  })

  test('a waiting step never revives a run that ended', async () => {
    await record('session-1', using('read'))
    await record('session-1', IDLE)
    sent = []
    time += 15_000
    await runScheduled()

    expect(sent).toEqual([])
    expect(sessions.get('session-1')?.phase).toBe('done')
  })

  test('a step that went back before its turn is not sent', async () => {
    await record('session-1', using('read'))
    await record('session-1', RUNNING)
    time += 15_000
    await runScheduled()

    expect(sent).toEqual([])
  })

  test('a phase change goes at once, at full priority', async () => {
    await record('session-1', APPROVAL)

    expect(sent).toHaveLength(2)
    expect(sent[0]?.priority).toBeUndefined()
  })

  test('a refused step is not retried', async () => {
    responses = { 'la-1': { status: 429 }, 'la-2': new Error('reset') }
    time += 15_000
    await record('session-1', using('read'))

    expect(sent).toHaveLength(2)
    expect(scheduled).toEqual([])
    expect(tokensOf('session-1')).toEqual(['la-1', 'la-2'])
  })
})

describe('Live Activity access', () => {
  test('a row whose reader lost access leaves the card; the last one ends it empty', async () => {
    await store.addToken('session-2', token('la-1'), row('Two'))
    delete conversations['session-1']
    await record('session-1', APPROVAL)

    expect(contentOf('la-1')).toMatchObject({
      event: 'update',
      'content-state': card([['session-2', 'Two', 'running']], 1),
    })
    expect(contentOf('la-2')).toEqual({
      timestamp: 100,
      event: 'end',
      'content-state': card([], 0),
      'dismissal-date': 100,
    })
    expect(tokensOf('session-1')).toEqual(['la-1'])
  })

  test('a later sign-in cannot adopt an old card or one missing its device', async () => {
    await store.addToken('session-1', { ...token('old'), authSessionId: 'previous' }, row('One'))
    await store.addToken('session-1', { ...token('legacy'), deviceId: undefined }, row('One'))
    await record('session-1', RUNNING)

    for (const id of ['old', 'legacy'])
      expect(contentOf(id)).toMatchObject({ event: 'end', 'content-state': card([], 0) })
  })

  test('a phone that signed out gets no more titles', async () => {
    await store.addToken('session-1', { ...token('la-gone'), deviceId: 'gone' }, row('One'))
    await record('session-1', RUNNING)

    expect(contentOf('la-gone')).toMatchObject({ event: 'end', 'content-state': card([], 0) })
    expect(tokensOf('session-1')).toEqual(['la-1', 'la-2'])
  })
})

describe('Android cards', () => {
  const android = (userId: string, deviceId: string, projectId = 'ngertiin-fcm'): PushDevice => ({
    userId,
    authSessionId: 'current',
    token: `fcm-${deviceId}`,
    deviceId,
    platform: 'android',
    environment: 'production',
    projectId,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  })
  const cards = () => androidSent.map((s) => JSON.parse(s.card) as unknown)

  beforeEach(() => {
    devices.teammate = [android('teammate', 'pixel'), android('teammate', 'other', 'other-fcm')]
    devices.outsider = [android('outsider', 'out')]
    for (const id of ['session-5', 'session-6']) {
      conversations[id] = {
        userId: 'viewer',
        teamId: 'team-1',
        title: id,
        watcherIds: ['teammate', 'outsider'],
      }
    }
  })

  test("a watcher's phone gets the same card as a data message, without APNs", async () => {
    await recordLiveActivityState({ ...deps, credentials: () => null }, 'session-5', RUNNING)

    expect(sent).toEqual([])
    expect(androidSent).toEqual([
      {
        project: 'ngertiin-fcm',
        token: 'fcm-pixel',
        card: JSON.stringify({
          ...cardOf([['session-5', 'session-5', 'running']], 1, 0, 'teammate'),
          asOf: time,
        }),
      },
    ])
  })

  test('one card lists all runs, follows the step rule and goes with the last', async () => {
    await record('session-5', RUNNING)
    await record('session-6', RUNNING)
    await record('session-6', using('edit'))
    expect(androidSent).toHaveLength(2)
    expect(cards()[1]).toMatchObject({ active: 2 })

    time += 15_000
    await runScheduled()
    expect(cards()[2]).toMatchObject({ sessions: [{ id: 'session-6', activity: 'edit' }, {}] })

    await record('session-6', IDLE)
    await record('session-5', IDLE)
    expect(cards().at(-1)).toMatchObject({ active: 0 })
    expect(tokensOf('session-5')).toEqual([])
    expect(tokensOf('session-6')).toEqual([])
  })

  test('a run that starts while the end is on its way keeps the card', async () => {
    await record('session-5', RUNNING)
    const racing: LiveActivityDeps = {
      ...deps,
      sendActivity: async (...args) => {
        time += 100
        await record('session-6', RUNNING)

        return deps.sendActivity(...args)
      },
    }

    await recordLiveActivityState(racing, 'session-5', IDLE)
    expect(tokensOf('session-5')).toEqual([])
    expect(tokensOf('session-6')).toEqual(['android:teammate:pixel'])
    // The delayed final send must be older than the newly started run it raced.
    expect(cards().at(-2)).toMatchObject({ asOf: time, active: 1 })
    expect(cards().at(-1)).toMatchObject({ asOf: time - 100, active: 0 })
  })

  test('no longer watching clears the card; signing out stops it', async () => {
    await record('session-5', RUNNING)
    conversations['session-5']!.watcherIds = []
    await record('session-5', APPROVAL)
    expect(cards().at(-1)).toEqual({ ...cardOf([], 0, 0, 'teammate'), asOf: time })

    await record('session-6', RUNNING)
    devices.teammate = []
    androidSent = []
    await record('session-6', APPROVAL)
    expect(androidSent).toEqual([])
    expect(tokensOf('session-6')).toEqual([])
  })

  test('a rotated FCM token is used for the next update', async () => {
    await record('session-5', RUNNING)
    devices.teammate = [{ ...android('teammate', 'pixel'), token: 'fcm-new' }]
    await record('session-5', APPROVAL)

    expect(androidSent.map((s) => s.token)).toEqual(['fcm-pixel', 'fcm-new'])
  })

  test('a dead token is forgotten; a failed phase is retried', async () => {
    androidResponses = { 'fcm-pixel': new Error('unavailable') }
    await record('session-5', RUNNING)
    expect(scheduled.map((s) => s.delayMs)).toEqual([LIVE_ACTIVITY_RETRY_MS[0]!])

    androidResponses = { 'fcm-pixel': { status: 404, deadToken: true } }
    await runScheduled()
    expect(removedDevices).toEqual(['fcm-pixel'])
    expect(tokensOf('session-5')).toEqual([])
    expect(scheduled).toEqual([])
  })
})

describe('Live Activity pushes', () => {
  test('an idle runtime ends a card with nothing else running', async () => {
    await record('session-1', IDLE)

    expect(sent.map((r) => r.deviceToken)).toEqual(['la-1', 'la-2'])
    expect(sent[0]).toEqual({
      deviceToken: 'la-1',
      environment: 'production',
      pushType: 'liveactivity',
      payload: {
        aps: {
          timestamp: 100,
          event: 'end',
          'content-state': card([['session-1', 'One', 'done']], 0),
          'dismissal-date': 100 + LIVE_ACTIVITY_DISMISS_S,
        },
      },
    })
    expect(tokensOf('session-1')).toEqual([])
    expect(tokensOf('session-2')).toEqual(['la-other'])
  })

  test('a lost runtime connection shows Unavailable without ending the card', async () => {
    await record('session-1', RUNNING)
    sent = []
    await record('session-1', { state: 'disconnected' })

    expect(contentOf('la-1')).toEqual({
      timestamp: 100,
      event: 'update',
      'content-state': card([['session-1', 'One', 'unavailable']], 0),
    })
    expect(tokensOf('session-1')).toEqual(['la-1', 'la-2'])

    await record('session-1', RUNNING)
    expect(contentOf('la-1')).toMatchObject({
      event: 'update',
      'content-state': card([['session-1', 'One', 'running']], 1),
    })
  })

  test('only a phase change is pushed', async () => {
    await record('session-1', RUNNING)
    await record('session-1', runtime('active', { phase: 'thinking' }))

    expect(sent.map((r) => r.deviceToken)).toEqual(['la-1', 'la-2'])
  })

  test('one card lists all its conversations and ends only with the last', async () => {
    await store.addToken('session-2', token('la-1'), row('Two'))
    await record('session-1', IDLE)

    expect(contentOf('la-1')).toEqual({
      timestamp: 100,
      event: 'update',
      'content-state': card(
        [
          ['session-1', 'One', 'done'],
          ['session-2', 'Two', 'running'],
        ],
        1,
      ),
    })
    expect(contentOf('la-2')).toMatchObject({ event: 'end' })
    expect(tokensOf('session-2')).toEqual(['la-other', 'la-1'])

    await record('session-2', runtime('active', { phase: 'resume_disconnected' }))

    expect(contentOf('la-1')).toMatchObject({
      event: 'end',
      'content-state': card(
        [
          ['session-2', 'Two', 'stopped'],
          ['session-1', 'One', 'done'],
        ],
        0,
      ),
    })
    expect(tokensOf('session-1')).toEqual([])
    expect(tokensOf('session-2')).toEqual([])
  })

  test('shows the three newest conversations and counts the rest', async () => {
    for (const id of ['a', 'b', 'c', 'd']) await store.addToken(id, token('la-1'), row(id))
    await record('c', APPROVAL)

    expect(contentOf('la-1')).toMatchObject({
      event: 'update',
      'content-state': card(
        [
          ['c', 'c', 'approval'],
          ['d', 'd', 'running'],
          ['b', 'b', 'running'],
        ],
        5,
        2,
      ),
    })
  })

  test('an approval updates the card and keeps its token', async () => {
    await record('session-1', APPROVAL)

    expect(sent[0]?.payload).toEqual({
      aps: {
        timestamp: 100,
        event: 'update',
        'content-state': card([['session-1', 'One', 'approval']], 1),
      },
    })
    expect(tokensOf('session-1')).toEqual(['la-1', 'la-2'])
  })

  test('a throttled or failed end keeps the token and is retried until it lands', async () => {
    responses = { 'la-1': { status: 429, reason: 'TooManyRequests' }, 'la-2': new Error('reset') }
    await record('session-1', IDLE)

    expect(tokensOf('session-1')).toEqual(['la-1', 'la-2'])
    expect(scheduled.map((s) => s.delayMs)).toEqual([LIVE_ACTIVITY_RETRY_MS[0]!])

    responses = { 'la-2': { status: 503 } }
    sent = []
    await runScheduled()
    expect(sent.map((r) => r.deviceToken)).toEqual(['la-1', 'la-2'])
    expect(contentOf('la-1')).toMatchObject({
      event: 'end',
      'content-state': card([['session-1', 'One', 'done']], 0),
    })
    expect(tokensOf('session-1')).toEqual(['la-2'])

    responses = {}
    await runScheduled()
    expect(tokensOf('session-1')).toEqual([])
    expect(scheduled).toEqual([])
  })

  test('gives up after the last retry without dropping the token', async () => {
    responses = { 'la-1': { status: 500 }, 'la-2': { status: 500 } }
    await record('session-1', IDLE)
    for (const _ of LIVE_ACTIVITY_RETRY_MS) await runScheduled()

    expect(scheduled).toEqual([])
    expect(tokensOf('session-1')).toEqual(['la-1', 'la-2'])
  })

  test('a retry never overwrites a newer phase', async () => {
    responses = { 'la-1': { status: 503 } }
    await record('session-1', IDLE)
    expect(tokensOf('session-1')).toEqual(['la-1'])

    responses = {}
    await record('session-1', RUNNING)
    sent = []
    await runScheduled()

    expect(sent).toEqual([])
    expect(sessions.get('session-1')?.phase).toBe('running')
  })

  test('a retry skips a token that was removed meanwhile', async () => {
    responses = { 'la-1': { status: 429 }, 'la-2': { status: 429 } }
    await record('session-1', APPROVAL)
    await store.removeToken('la-2')
    responses = {}
    sent = []
    await runScheduled()

    expect(sent.map((r) => r.deviceToken)).toEqual(['la-1'])
  })

  test('drops a token APNs says is dead from every conversation', async () => {
    await store.addToken('session-2', token('la-1'), row('Two'))
    responses = { 'la-1': { status: 410, reason: 'Unregistered' } }
    await record('session-1', APPROVAL)

    expect(tokensOf('session-1')).toEqual(['la-2'])
    expect(tokensOf('session-2')).toEqual(['la-other'])
    expect(scheduled).toEqual([])
  })

  test('is a no-op without APNs credentials', async () => {
    await recordLiveActivityState({ ...deps, credentials: () => null }, 'session-1', IDLE)

    expect(sent).toEqual([])
  })

  test('a conversation without activities only keeps its phase', async () => {
    await record('session-9', IDLE)

    expect(sessions.get('session-9')?.phase).toBe('done')
    expect(sent).toEqual([])
  })
})

describe('Live Activities for watched conversations', () => {
  const phone = (userId: string, deviceId: string, start: string): PushDevice => ({
    userId,
    authSessionId: 'current',
    token: `device-${deviceId}`,
    deviceId,
    platform: 'ios',
    environment: 'production',
    liveActivityStartToken: start,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  })

  beforeEach(() => {
    conversations['session-5'] = {
      userId: 'viewer',
      teamId: 'team-1',
      title: 'Five',
      watcherIds: ['viewer', 'teammate', 'outsider'],
    }
  })

  test("a watched conversation that starts running joins the watcher's card", async () => {
    await record('session-5', RUNNING)

    expect(tokensOf('session-5')).toEqual(['la-1', 'la-2', 'la-other'])
    expect(contentOf('la-1')).toMatchObject({
      event: 'update',
      'content-state': card(
        [
          ['session-5', 'Five', 'running'],
          ['session-1', 'One', 'running'],
        ],
        2,
      ),
    })
  })

  test('a phone without a card gets one started over APNs', async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    devices.outsider = [phone('outsider', 'phone-o', 'start-o')]
    await record('session-5', RUNNING)

    expect(sent.map((r) => r.deviceToken)).not.toContain('start-o')
    expect(sent.find((r) => r.deviceToken === 'start-t')).toEqual({
      deviceToken: 'start-t',
      environment: 'production',
      pushType: 'liveactivity',
      payload: {
        aps: {
          timestamp: 100,
          event: 'start',
          'attributes-type': 'LiveActivityAttributes',
          attributes: {},
          'content-state': card([['session-5', 'Five', 'running']], 1, 0, 'teammate'),
          alert: { title: 'Five', body: 'Running' },
        },
      },
    })
  })

  test("the started card carries the Bot's face", async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    conversations['session-5']!.avatar = '07-ada'
    await record('session-5', using('edit'))

    expect(propsOf('start-t').sessions[0]).toMatchObject({
      activity: 'edit',
      startedAt: 100,
      face: expect.stringMatching(/^data:image\/png;base64,/),
    })
  })

  test('Code and untitled sessions never reveal task titles or the first message', async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    const task = conversations['session-5']!

    task.title = 'private prompt'
    task.workspace = { projectId: 'project' }
    await record('session-5', RUNNING)
    expect(propsOf('start-t').sessions[0]?.title).toBe('Ngertiin · Code')
    expect(JSON.stringify(sent)).not.toContain('private prompt')
    task.workspace = undefined
    task.firstMessage = 'first message'
    task.title = ''
    await record('session-5', APPROVAL)
    expect(propsOf('la-1').sessions[0]?.title).toBe('Ngertiin')
    expect(JSON.stringify(sent)).not.toContain('first message')
  })

  test('a dead push-to-start token is removed conditionally', async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    responses = { 'start-t': { status: 410 } }
    const cleared: string[][] = []

    await recordLiveActivityState(
      {
        ...deps,
        clearStart: async (...args) => {
          cleared.push(args)
        },
      },
      'session-5',
      RUNNING,
    )
    expect(cleared).toEqual([['teammate', 'phone-t', 'start-t']])
  })

  test('a refused start frees the phone for the next run', async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    responses = { 'start-t': { status: 429 } }
    await record('session-5', RUNNING)

    expect(starts.size).toBe(0)
  })

  test('a phone whose card is listed, or still running, is not started again', async () => {
    devices.viewer = [phone('viewer', 'phone-v', 'start-v')]
    await store.addToken('session-1', { ...token('la-v'), deviceId: 'phone-v' }, row('One'))
    await record('session-5', RUNNING)
    await record('session-5', runtime('active', { phase: 'thinking' }))

    expect(sent.map((r) => r.deviceToken)).not.toContain('start-v')
    expect(tokensOf('session-5')).toContain('la-v')
  })

  test('a card older than its iOS lifetime gets a new one instead', async () => {
    devices.viewer = [phone('viewer', 'phone-v', 'start-v')]
    await store.addToken(
      'session-1',
      { ...token('la-old'), deviceId: 'phone-v', registeredAt: new Date(100_000 - 9 * 3600_000) },
      row('One'),
    )
    await record('session-5', RUNNING)

    expect(tokensOf('session-5')).not.toContain('la-old')
    expect(sent.map((r) => r.deviceToken)).toContain('start-v')
  })

  test('a phone waiting for its started card gets no second one; the card picks up what ran meanwhile', async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    conversations['session-6'] = { ...conversations['session-5']!, title: 'Six' }
    await record('session-5', RUNNING)
    await record('session-5', APPROVAL)
    await record('session-5', RUNNING)
    await record('session-6', RUNNING)

    expect(sent.filter((r) => r.deviceToken === 'start-t')).toHaveLength(1)

    sent = []
    await registerLiveActivityToken(
      deps,
      'session-5',
      {
        token: 'la-t',
        userId: 'teammate',
        environment: 'production',
        deviceId: 'phone-t',
        authSessionId: 'current',
      },
      row('Five'),
      RUNNING,
    )

    expect(tokensOf('session-6')).toEqual(['la-1', 'la-2', 'la-other', 'la-t'])
    expect(contentOf('la-t')).toMatchObject({
      event: 'update',
    })
    expect(propsOf('la-t')).toMatchObject({ more: 0, active: 2 })
  })

  test('a conversation that stops running joins no card', async () => {
    devices.teammate = [phone('teammate', 'phone-t', 'start-t')]
    await record('session-5', IDLE)

    expect(sent).toEqual([])
    expect(tokensOf('session-5')).toEqual([])
  })
})

describe('Live Activity registration', () => {
  test('a runtime that went idle before the token arrived ends the card on registration', async () => {
    await registerLiveActivityToken(deps, 'session-3', token('late'), row('Three'), IDLE)

    expect(sent.map((r) => r.deviceToken)).toEqual(['late'])
    expect(contentOf('late')).toMatchObject({
      event: 'end',
      'content-state': card([['session-3', 'Three', 'done']], 0),
    })
    expect(tokensOf('session-3')).toEqual([])
  })

  test('a running runtime keeps the card running; an unknown one pushes nothing', async () => {
    await registerLiveActivityToken(deps, 'session-3', token('new'), row('Three'), RUNNING)
    expect(contentOf('new')).toMatchObject({
      event: 'update',
      'content-state': card([['session-3', 'Three', 'running']], 1),
    })

    sent = []
    await registerLiveActivityToken(deps, 'session-4', token('new'), row('Four'), null)
    expect(sent).toEqual([])
    expect(tokensOf('session-3')).toEqual(['new'])
  })

  test('a second phone joins a conversation already waiting for approval', async () => {
    await record('session-1', APPROVAL)
    sent = []
    await registerLiveActivityToken(deps, 'session-1', token('la-3'), row('One'), APPROVAL)

    expect(sent.map((r) => r.deviceToken)).toEqual(['la-3'])
    expect(contentOf('la-3')).toMatchObject({ event: 'update' })
  })
})
