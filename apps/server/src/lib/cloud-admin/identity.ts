import { randomBytes, randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { cloudTransaction } from '@/lib/billing/storage'
import { AppError } from '@/lib/errors'
import {
  base32Decode,
  base32Encode,
  matchTotp,
  newRecoveryCodes,
  normalizeRecoveryCode,
} from '@/lib/identity/mfa-codes'
import { users } from '@/lib/identity/shared'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'

import { audit, closed, unauthenticated, unverified } from './audit'
import { privateConfig, ownerFactor } from './settings'
import { adminStore } from './store'

import type { Owner, OwnerSession } from './store'
import type { Transaction } from '@/lib/billing/storage'

export type Principal = { owner: Owner; session: OwnerSession }

async function verified(tx: Transaction, userId: string, lock = true) {
  const filter = { _id: new ObjectId(userId), deletedAt: { $exists: false as const } }
  const opts = { session: tx.session, projection: { email: 1 } }
  const user = lock
    ? await users().findOneAndUpdate(filter, { $set: { cloudFence: randomUUID() } }, opts)
    : await users().findOne(filter, opts)

  if (!user?.email) throw closed()

  return user
}

// Private bootstrap only. The pinned user must already exist. No enrollment or
// reset handler is registered on the workspace server.
export async function provisionOwner(password: string) {
  const { ownerId } = privateConfig()

  if (password.length < 16 || password.length > 256)
    throw new Error('Use a password between 16 and 256 characters')
  const hash = await Bun.password.hash(password, { algorithm: 'argon2id' })
  const secret = base32Encode(randomBytes(20))
  const recovery = newRecoveryCodes()

  return cloudTransaction(async (tx) => {
    await verified(tx, ownerId)
    if (await adminStore().owners.findOne({}, { session: tx.session })) throw closed()
    await adminStore().owners.insertOne(
      {
        _id: 'owner',
        userId: ownerId,
        epoch: 1,
        password: hash,
        factor: ownerFactor.seal(secret),
        lastStep: -1,
        recovery: recovery.hashes,
      },
      { session: tx.session },
    )
    await audit(tx, { actor: 'owner', action: 'provision_owner' })

    return { secret, codes: recovery.codes }
  })
}

export async function currentOwner(tx: Transaction, lock = false) {
  const { ownerId } = privateConfig()
  const { owners } = adminStore()
  const opts = { session: tx.session }
  const query = { _id: 'owner' as const, userId: ownerId, disabled: { $ne: true } }
  const owner = lock
    ? await owners.findOneAndUpdate(query, { $set: { fence: randomUUID() } }, opts)
    : await owners.findOne(query, opts)

  if (!owner || (await owners.countDocuments({}, { ...opts, limit: 2 })) !== 1) throw closed()
  await verified(tx, ownerId, lock)

  return owner
}

export async function attempt(scope: 'login' | 'recover' | 'step' | 'confirm') {
  const window = 5 * 60_000
  const time = Math.floor(Date.now() / window)
  const _id = `${scope}.${String(time)}`
  const doc = await adminStore().attempts.findOneAndUpdate(
    { _id },
    { $inc: { count: 1 }, $setOnInsert: { expires: new Date((time + 1) * window) } },
    { upsert: true, returnDocument: 'after' },
  )

  if (!doc || doc.count > 10) throw new AppError(429, 'try_later', 'Try again in a few minutes')

  return _id
}

async function checkPassword(password: string) {
  const owner = await cloudTransaction((tx) => currentOwner(tx))

  if (!(await Bun.password.verify(password, owner.password))) throw unverified()

  return owner
}

export async function verifyStep(tx: Transaction, owner: Owner, code: string) {
  const step = matchTotp(base32Decode(ownerFactor.open(owner.factor)), code)

  if (step === null || step <= owner.lastStep) throw unverified()
  const result = await adminStore().owners.updateOne(
    { _id: 'owner', epoch: owner.epoch, lastStep: { $lt: step } },
    { $set: { lastStep: step } },
    { session: tx.session },
  )

  if (!result.modifiedCount) throw unverified()
}

export async function login(password: string, code: string, stopOnly = false) {
  const limit = await attempt('login')
  const checked = await checkPassword(password)
  const token = generateOpaqueToken()

  return cloudTransaction(async (tx) => {
    const owner = await currentOwner(tx, true)

    if (owner.epoch !== checked.epoch || owner.password !== checked.password || owner.pending)
      throw unverified()
    await verifyStep(tx, owner, code)
    const ref = randomUUID()
    const { sessions, attempts } = adminStore()

    await sessions.insertOne(
      {
        _id: hashToken(token),
        ref,
        stopOnly,
        userId: owner.userId,
        epoch: owner.epoch,
        issued: tx.now,
        seen: tx.now,
        expires: new Date(tx.now.getTime() + 8 * 3600_000),
      },
      { session: tx.session },
    )
    await attempts.deleteOne({ _id: limit }, { session: tx.session })
    await audit(
      tx,
      { actor: 'owner', action: stopOnly ? 'emergency_login' : 'login', subject: ref },
      stopOnly,
    )

    return token
  })
}

export async function identify(tx: Transaction, token: string | undefined): Promise<Principal> {
  if (!token) throw unauthenticated()
  const owner = await currentOwner(tx, true)

  if (owner.pending) throw unauthenticated()
  const session = await adminStore().sessions.findOneAndUpdate(
    {
      _id: hashToken(token),
      userId: owner.userId,
      epoch: owner.epoch,
      revoked: { $exists: false },
      seen: { $gt: new Date(tx.now.getTime() - 30 * 60_000) },
      expires: { $gt: tx.now },
    },
    { $set: { seen: tx.now } },
    { session: tx.session, returnDocument: 'after' },
  )

  if (!session) throw unauthenticated()

  return { owner, session }
}

export async function revoke(tx: Transaction, ref: string) {
  const changed = await adminStore().sessions.updateOne(
    { ref, revoked: { $exists: false } },
    { $set: { revoked: tx.now } },
    { session: tx.session },
  )

  if (!changed.modifiedCount) throw unauthenticated()
}

export async function beginRecovery(password: string, recovery: string) {
  const limit = await attempt('recover')
  const checked = await checkPassword(password)
  const challenge = generateOpaqueToken()
  const secret = base32Encode(randomBytes(20))
  const digest = hashToken(normalizeRecoveryCode(recovery))

  return cloudTransaction(async (tx) => {
    const owner = await currentOwner(tx, true)

    if (
      checked.epoch !== owner.epoch ||
      owner.password !== checked.password ||
      !owner.recovery.includes(digest)
    )
      throw unverified()
    const { owners, sessions, attempts } = adminStore()
    const expires = new Date(tx.now.getTime() + 600_000)
    const pending = { challenge: hashToken(challenge), factor: ownerFactor.seal(secret), expires }

    await owners.updateOne(
      { _id: 'owner' },
      { $set: { pending }, $pull: { recovery: digest }, $inc: { epoch: 1 } },
      { session: tx.session },
    )
    await sessions.updateMany(
      { revoked: { $exists: false } },
      { $set: { revoked: tx.now } },
      { session: tx.session },
    )
    await attempts.deleteOne({ _id: limit }, { session: tx.session })
    await audit(tx, { actor: 'owner', action: 'recovery_started' })

    return { challenge, secret, expires }
  })
}

export async function finishRecovery(challenge: string, code: string) {
  const limit = await attempt('confirm')
  const recovery = newRecoveryCodes()

  return cloudTransaction(async (tx) => {
    const { owners, attempts } = adminStore()
    const owner = await currentOwner(tx, true)
    const pending = owner.pending

    if (!pending || pending.expires <= tx.now || pending.challenge !== hashToken(challenge))
      throw unverified()
    const step = matchTotp(base32Decode(ownerFactor.open(pending.factor)), code)

    if (step === null) throw unverified()
    await owners.updateOne(
      { _id: 'owner' },
      {
        $set: { factor: pending.factor, lastStep: step, recovery: recovery.hashes },
        $unset: { pending: '' },
        $inc: { epoch: 1 },
      },
      { session: tx.session },
    )
    await attempts.deleteOne({ _id: limit }, { session: tx.session })
    await audit(tx, { actor: 'owner', action: 'recovery_completed' })

    return { codes: recovery.codes }
  })
}
