import { afterAll, beforeEach, expect, test } from 'bun:test'

import '@/routes/agent'
import { config } from '@/config'
import { useCloudComputeTasks } from '@/lib/test/doubles/cloud-compute-tasks'

import { queueManagedSend } from './managed-task-send'

import type { queueManagedTask } from '@/lib/cloud-compute/tasks'

type Queued = Parameters<typeof queueManagedTask>[0]

const queued: Queued[] = []

useCloudComputeTasks({
  queueManagedTask: (input: Queued): ReturnType<typeof queueManagedTask> => {
    queued.push(input)

    return Promise.resolve({ id: 'operation-1', revision: 1, streamId: 'stream-1' })
  },
})

const USER = '64b5f1c2e4b0a1d2c3e4f5a6'
const PLAN = 'c10d0000-0000-5000-a000-000000000000'
const OTHER = '11111111-1111-4111-8111-111111111111'
const offer = { connectionId: PLAN, revision: 3, version: 'a'.repeat(64) }
const cloud = { ...config.cloud }

type Selection = Parameters<typeof queueManagedSend>[0]
type Send = Parameters<typeof queueManagedSend>[1]

function send(
  body: Partial<Send['body']> = {},
  over: Partial<Send> = {},
  selection: Selection = {},
) {
  return queueManagedSend({ boundProviderConnectionId: PLAN, ...selection }, {
    requestId: 'request-1',
    userId: USER,
    runOwnerUserId: USER,
    sessionId: 'task-1',
    teamId: 'team-1',
    streamId: 'stream-1',
    body: { clientCapabilities: { serverQueue: true }, managedOffer: offer, ...body },
    readOnlyResume: false,
    conversation: null,
    clientView: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
    credentialAccess: undefined,
    context: { locale: 'en' },
    ...over,
  } as Send)
}
const stored = (fields: object = {}) =>
  ({
    sessionId: 'task-1',
    userId: USER,
    teamId: 'team-1',
    runtimeId: 'device-1',
    ...fields,
  }) as never

beforeEach(() => {
  queued.length = 0
  Object.assign(config.cloud, { provisioning: true, aiProvider: { model: 'plan-model' } })
})
afterAll(() => {
  Object.assign(config.cloud, cloud)
})

test('a new Task is queued with its reviewed offer and no made-up runtime', async () => {
  const response = await send({ initialSessionConfig: { model: 'default' } })

  expect(response?.status).toBe(202)
  expect(await response?.json()).toMatchObject({ status: 'queued', streamId: 'stream-1' })
  expect(queued).toEqual([
    expect.objectContaining({
      teamId: 'team-1',
      userId: USER,
      sessionId: 'task-1',
      connectionId: PLAN,
      revision: 3,
      version: offer.version,
      runtimeId: undefined,
      model: undefined,
      locale: 'en',
    }),
  ])
  expect(queued[0]?.message).toMatchObject({
    id: 'm1',
    source: 'app',
    actorUserId: USER,
    renderedText: 'hi',
    chat: { streamId: 'stream-1', message: { id: 'm1', role: 'user' } },
  })
})

test('only the selected managed Pi model maps back to the pinned supplier ID', async () => {
  const reply = await send({ initialSessionConfig: { model: 'custom-openai/plan-model' } })

  expect(reply?.status).toBe(202)
  expect(queued[0]?.model).toBe('plan-model')
})

test('a resent copy reaches the queue unchanged once its Task exists', async () => {
  await send()
  await send({}, { conversation: stored() })
  const [first, second] = queued.map(({ message, ...input }) => ({ ...input, chat: message.chat }))

  expect(second).toEqual(first)
})

test('a retry returns the original operation stream when the caller proposes a new one', async () => {
  const response = await send({}, { conversation: stored(), streamId: 'another-stream' })

  expect(await response?.json()).toEqual({ status: 'queued', streamId: 'stream-1' })
})

test('an existing Task needs no offer', async () => {
  const response = await send(
    { managedOffer: undefined, runtimeId: 'device-1' },
    { conversation: stored() },
  )

  expect(response?.status).toBe(202)
  expect(queued[0]).toMatchObject({ runtimeId: 'device-1', revision: undefined })
})

test.each([
  ['no offer for a new Task', { managedOffer: undefined }, {}],
  ['an offer for another account', { managedOffer: { ...offer, connectionId: OTHER } }, {}],
  ['a malformed offer', { managedOffer: { ...offer, version: 'x' } }, {}],
  ['a model outside the plan', { initialSessionConfig: { model: 'other' } }, {}],
  ['another harness', { agentRuntime: 'codex' }, {}],
  ["someone else's Task", {}, { runOwnerUserId: OTHER, conversation: stored() }],
] as const)('refuses %s', async (_name, body, over) => {
  expect(await send(body as never, over as never).catch((error: unknown) => error)).toBeInstanceOf(
    Error,
  )
  expect(queued).toEqual([])
})

test.each([
  ['a personal account', {}, {}, { boundProviderConnectionId: OTHER }],
  ['a continuation', { continueAfterInterruption: true }, {}, {}],
  ['a held queue resume', { resumeQueueRevision: 1 }, {}, {}],
  ['a read-only resume', {}, { readOnlyResume: true }, {}],
  ['project work', {}, { conversation: stored({ workspace: { projectId: 'p1' } }) }, {}],
  ['the Chief', {}, { conversation: stored({ chiefPrivate: true }) }, {}],
  ['a launch', {}, {}, { launch: {} }],
] as const)(
  'leaves %s to its own path, with no runtime made up for it',
  async (_n, body, over, pick) => {
    expect(await send({ managedOffer: undefined, ...body }, over, pick)).toBeUndefined()
    if (!('conversation' in over))
      expect(await send(body as never, over, pick).catch((e: unknown) => e)).toBeInstanceOf(Error)
    expect(queued).toEqual([])
  },
)

test('an offer for the plan never reaches a Task on another account', async () => {
  const pick = { boundProviderConnectionId: OTHER }

  expect(
    await send({ runtimeId: 'device-1' }, {}, pick).catch((error: unknown) => error),
  ).toBeInstanceOf(Error)
})

test('stays on the direct path while provisioning is off', async () => {
  Object.assign(config.cloud, { provisioning: false })
  expect(await send({ runtimeId: 'device-1' })).toBeUndefined()
  expect(await send().catch((error: unknown) => error)).toBeInstanceOf(Error)
})
