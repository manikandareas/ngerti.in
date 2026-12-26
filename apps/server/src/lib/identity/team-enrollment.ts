import { ObjectId as MongoObjectId } from 'mongodb'

import { config } from '@/config'
import { upsertCachedTeam } from '@/lib/agent/directory'
import { mapTeam, teams, users } from '@/lib/identity/shared'
import { waitlist } from '@/lib/waitlist-store'

import type { NgertiinTeamDoc } from '@/lib/identity/shared'
import type { NgertiinTeam, NgertiinTeamRole } from '@/lib/identity/types'
import type { ClientSession, Filter, ObjectId } from 'mongodb'

export async function createTeamForUser(
  userId: string,
  name: string,
  importing?: { session: ClientSession; id: ObjectId },
): Promise<NgertiinTeam> {
  const teamName = name.trim()

  if (!teamName) {
    throw new Error('Team name is required')
  }
  if (teamName.length > 80) {
    throw new Error('Team name is too long')
  }

  if (!MongoObjectId.isValid(userId)) {
    throw new Error('Invalid userId')
  }
  const userObjectId = new MongoObjectId(userId)
  const user = await users().findOne(
    {
      _id: userObjectId,
      deletedAt: { $exists: false },
    },
    { session: importing?.session },
  )

  if (!user) {
    throw new Error('User not found')
  }

  const now = new Date()
  // The seeded membership is the single source of the role echoed back to the
  // caller — derived, not restated, so a change to the seeding rule can never
  // make the response disagree with what was persisted.
  const creator = { userId: user._id, role: 'ADMINISTRATOR' as const, joinedAt: now }
  const team: NgertiinTeamDoc = {
    _id: importing?.id ?? new MongoObjectId(),
    name: teamName,
    avatarUrl: '',
    ownerID: user._id,
    contactEmails: [user.email],
    members: [creator],
    createdAt: now,
    updatedAt: now,
  }

  if (config.cloud.enabled && !importing) {
    const { cloudTransaction } = await import('@/lib/billing/storage')

    // Only the first workspace this verified founder creates can receive the trial.
    // Joining another team, importing one or retrying setup cannot move it.
    await cloudTransaction(async (tx) => {
      const { session } = tx

      await teams().insertOne(team, { session })
      const entry = await waitlist().findOneAndUpdate(
        {
          _id: user.email,
          'invitation.userId': userId,
          'invitation.activatedAt': { $exists: true },
          'invitation.teamId': { $exists: false },
        },
        {
          $set: {
            'invitation.teamId': team._id.toHexString(),
            'invitation.joinedAt': creator.joinedAt,
          },
        },
        { session, returnDocument: 'after' },
      )

      if (entry?.invitation?.trialApproval) {
        const { activateApprovedTrial } = await import('@/lib/cloud-admin/funding')

        await activateApprovedTrial(tx, entry.invitation)
      }
    })
  } else {
    await teams().insertOne(team, { session: importing?.session })
  }
  const mapped = mapTeam(team)

  if (!importing) {
    upsertCachedTeam(mapped)
    const { setupJoinedOwner } = await import('@/lib/agent/chief-setup')

    await setupJoinedOwner(userId, mapped.id)
  }

  return { ...mapped, role: creator.role }
}

export async function addUserToTeam(
  teamId: string,
  userId: string,
  role: NgertiinTeamRole = 'EDITOR',
): Promise<boolean> {
  if (!MongoObjectId.isValid(teamId) || !MongoObjectId.isValid(userId)) {
    throw new Error('Invalid teamId or userId')
  }
  const userObjectId = new MongoObjectId(userId)
  const teamObjectId = new MongoObjectId(teamId)
  const user = await users().findOne({
    _id: userObjectId,
    deletedAt: { $exists: false },
  })

  if (!user) return false

  const filter: Filter<NgertiinTeamDoc> = {
    _id: teamObjectId,
    deletedAt: { $exists: false },
    members: {
      $not: {
        $elemMatch: {
          userId: userObjectId,
          deletedAt: { $exists: false },
        },
      },
    },
  }

  const result = await teams().updateOne(filter, {
    $push: {
      members: {
        userId: userObjectId,
        role,
        joinedAt: new Date(),
      },
    },
    $set: { updatedAt: new Date() },
  })

  if (result.modifiedCount > 0) {
    const { setupJoinedOwner } = await import('@/lib/agent/chief-setup')

    await setupJoinedOwner(userId, teamId)
  }

  return result.modifiedCount > 0
}
