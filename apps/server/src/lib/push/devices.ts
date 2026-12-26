import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { getNgertiinUserForCredential } from '@/lib/identity/auth'
import { userSessions } from '@/lib/identity/sessions'

import type { ApnsEnvironment } from './apns'
import type { Collection } from 'mongodb'

export type PushDevice = {
  userId: string
  /** Sign-in session, distinct from a Bot's conversation id. Never supplied by the phone. */
  authSessionId?: string
  /** Rotates when the device, its owner, sign-in or answer preference changes. */
  registrationId?: string
  lockScreenAnswers?: boolean
  token: string
  deviceId: string
  platform: 'ios' | 'android'
  environment: ApnsEnvironment
  bundleId?: string
  projectId?: string
  /** Lets the backend start the app's Live Activity (iOS). */
  liveActivityStartToken?: string
  /** When the backend last started a card whose token has not come back. */
  liveActivityStartedAt?: Date
  /** Conversations waiting for that card. */
  liveActivityPending?: PendingLiveActivityRow[]
  /** Legacy phone flag, retained for older clients. Explicit account subscriptions govern delivery. */
  computerAlerts?: boolean
  createdAt: Date
  updatedAt: Date
}

export type PendingLiveActivityRow = { sessionId: string; teamId: string; title: string }

export type PushDeviceRegistration = Pick<
  PushDevice,
  | 'token'
  | 'deviceId'
  | 'platform'
  | 'environment'
  | 'bundleId'
  | 'projectId'
  | 'liveActivityStartToken'
  | 'computerAlerts'
  | 'lockScreenAnswers'
>

export type PushDeviceStore = {
  register: (userId: string, device: PushDeviceRegistration, authSessionId: string) => Promise<void>
  unregister: (userId: string, token: string, authSessionId: string) => Promise<void>
  listForUser: (userId: string) => Promise<PushDevice[]>
  removeToken: (token: string, registrationId?: string) => Promise<void>
}

const pushDevices = (): Collection<PushDevice> => db().collection<PushDevice>('push_devices')

/** The live session check also covers TTL expiry and any cleanup missed during a restart. */
export async function forgetSignedOutPhones(
  userId: string,
  scope?: { only: string } | { except: string },
) {
  await pushDevices().deleteMany({
    userId,
    ...(scope ? { authSessionId: 'only' in scope ? scope.only : { $ne: scope.except } } : {}),
  })
}

export async function setupPushDeviceIndexes(): Promise<void> {
  const collection = pushDevices()

  await collection.createIndex({ token: 1 }, { unique: true, name: 'push_device_token_unique' })
  await collection.createIndex({ userId: 1, deviceId: 1 }, { name: 'push_device_user_device' })
}

/** Reading a push destination never extends the idle life of a sign-in. */
async function liveDevice(device: PushDevice) {
  const { userId, authSessionId } = device

  if (!authSessionId || !ObjectId.isValid(authSessionId)) return false
  const session = await userSessions().findOne(
    { _id: new ObjectId(authSessionId), userId, expiresAt: { $gt: new Date() } },
    { projection: { createdAt: 1 } },
  )
  return !!session && !!(await getNgertiinUserForCredential(userId, session.createdAt))
}

export const pushDeviceStore: PushDeviceStore & {
  clearLiveActivityStartToken: (
    userId: string,
    deviceId: string,
    expectedToken: string,
  ) => Promise<void>
} = {
  // APNs may reject an old start token after the phone has already uploaded a new one.
  async clearLiveActivityStartToken(userId, deviceId, expectedToken) {
    await pushDevices().updateOne(
      { userId, deviceId, liveActivityStartToken: expectedToken },
      {
        $unset: { liveActivityStartToken: '', liveActivityStartedAt: '', liveActivityPending: '' },
      },
    )
  },
  // Keyed by the APNs token, so a phone that changes hands between accounts
  // moves to the new user; a device's rotated token replaces its old one.
  async register(userId, device, authSessionId) {
    const now = new Date()
    const previous = await pushDevices().findOne({
      userId,
      authSessionId,
      token: device.token,
      deviceId: device.deviceId,
      platform: device.platform,
      environment: device.environment,
    })
    const lockScreenAnswers = device.lockScreenAnswers === true
    const registrationId =
      previous?.registrationId &&
      previous.lockScreenAnswers === lockScreenAnswers &&
      previous.projectId === device.projectId &&
      previous.bundleId === device.bundleId
        ? previous.registrationId
        : randomUUID()

    await pushDevices().deleteMany({
      userId,
      deviceId: device.deviceId,
      token: { $ne: device.token },
    })
    await pushDevices().updateOne(
      { token: device.token },
      {
        $set: {
          ...device,
          userId,
          authSessionId,
          registrationId,
          lockScreenAnswers,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
        ...(!previous
          ? {
              $unset: {
                liveActivityPending: '' as const,
                liveActivityStartedAt: '' as const,
                ...(!device.liveActivityStartToken ? { liveActivityStartToken: '' as const } : {}),
                ...(!device.projectId ? { projectId: '' as const } : {}),
                ...(!device.bundleId ? { bundleId: '' as const } : {}),
                ...(device.computerAlerts === undefined ? { computerAlerts: '' as const } : {}),
              },
            }
          : {}),
      },
      { upsert: true },
    )
  },
  async unregister(userId, token, authSessionId) {
    await pushDevices().deleteOne({ userId, token, authSessionId })
  },
  async listForUser(userId) {
    const rows = await pushDevices().find({ userId }).toArray()
    const valid = await Promise.all(rows.map(liveDevice))
    // Reap expired or pre-session registrations without deleting a concurrent re-registration.
    await Promise.all(
      rows
        .filter((_, index) => !valid[index])
        .map((device) =>
          pushDevices().deleteOne({
            userId,
            token: device.token,
            registrationId: device.registrationId ?? { $exists: false },
          }),
        ),
    )
    return rows.filter((_, index) => valid[index])
  },
  async removeToken(token, registrationId) {
    await pushDevices().deleteOne({ token, ...(registrationId ? { registrationId } : {}) })
  },
}

// How long a started card may take to send its token before another is started.
const LIVE_ACTIVITY_START_WAIT_MS = 60_000

/** A phone gets one card started at a time: until that card's token comes
 *  back, a conversation that starts running waits for it instead of starting
 *  a second card, unless that token never came back. */
export async function beginLiveActivityStart(
  userId: string,
  deviceId: string,
  pending: PendingLiveActivityRow,
): Promise<boolean> {
  const since = new Date(Date.now() - LIVE_ACTIVITY_START_WAIT_MS)
  const started = await pushDevices().updateOne(
    {
      userId,
      deviceId,
      $or: [
        { liveActivityStartedAt: { $exists: false } },
        { liveActivityStartedAt: { $lt: since } },
      ],
    },
    { $set: { liveActivityStartedAt: new Date(), liveActivityPending: [pending] } },
  )

  if (started.modifiedCount > 0) return true
  await pushDevices().updateOne(
    { userId, deviceId, 'liveActivityPending.sessionId': { $ne: pending.sessionId } },
    { $push: { liveActivityPending: pending } },
  )

  return false
}

/** The started card's token came back: hands over the conversations waiting for it. */
export async function takeLiveActivityPending(
  userId: string,
  deviceId: string,
): Promise<PendingLiveActivityRow[]> {
  const before = await pushDevices().findOneAndUpdate(
    { userId, deviceId, liveActivityStartedAt: { $exists: true } },
    { $unset: { liveActivityStartedAt: '', liveActivityPending: '' } },
    { returnDocument: 'before' },
  )

  return before?.liveActivityPending ?? []
}
