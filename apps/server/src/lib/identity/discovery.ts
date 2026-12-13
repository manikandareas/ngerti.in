import { ObjectId as MongoObjectId } from 'mongodb'
import { upsertCachedTeam } from '@/lib/agent/directory'
import { extractEmailDomain, isPublicEmailDomain } from '@/lib/email-domains'
import { mapTeam, teams, users } from '@/lib/identity/shared'
import type { NgertiinTeam } from '@/lib/identity/types'

export async function setTeamAllowPersonalComputers(
  teamId: string,
  allowed: boolean,
): Promise<NgertiinTeam | null> {
  if (!MongoObjectId.isValid(teamId)) return null
  const result = await teams().findOneAndUpdate(
    { _id: new MongoObjectId(teamId), deletedAt: { $exists: false } },
    { $set: { allowPersonalComputers: allowed, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!result) return null
  const mapped = mapTeam(result)

  upsertCachedTeam(mapped)

  return mapped
}

export async function setTeamAllowedEmailDomains(
  teamId: string,
  domains: string[],
): Promise<NgertiinTeam | null> {
  if (!MongoObjectId.isValid(teamId)) return null
  const result = await teams().findOneAndUpdate(
    { _id: new MongoObjectId(teamId), deletedAt: { $exists: false } },
    { $set: { allowedEmailDomains: domains, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )

  if (!result) return null
  const mapped = mapTeam(result)

  upsertCachedTeam(mapped)

  return mapped
}

export type DiscoverableTeam = {
  id: string
  name: string
  avatarUrl: string
  memberCount: number
  /** Up to a handful of member names/avatars for the join UI's facepile. */
  memberPreviews: { name: string; avatarURL: string }[]
}

const DISCOVERABLE_MEMBER_PREVIEWS = 5

// Teams that advertise the user's email domain and that the user is not
// already an active member of. Public mailbox domains never match — they are
// rejected at write time too, but guard here so a stale document can't leak.
export async function getDiscoverableTeamsForEmail(
  userId: string,
  email: string,
): Promise<DiscoverableTeam[]> {
  if (!MongoObjectId.isValid(userId)) return []
  const domain = extractEmailDomain(email)

  if (!domain || isPublicEmailDomain(domain)) return []
  const userObjectId = new MongoObjectId(userId)
  const docs = await teams()
    .find({
      deletedAt: { $exists: false },
      allowedEmailDomains: domain,
      members: {
        $not: {
          $elemMatch: {
            userId: userObjectId,
            deletedAt: { $exists: false },
          },
        },
      },
    })
    .sort({ createdAt: 1 })
    .limit(50)
    .toArray()

  const activeMembersByTeam = new Map(
    docs.map((doc) => [doc._id.toHexString(), doc.members.filter((member) => !member.deletedAt)]),
  )
  const previewUserIds = [...activeMembersByTeam.values()].flatMap((members) =>
    members.slice(0, DISCOVERABLE_MEMBER_PREVIEWS).map((member) => member.userId),
  )
  const previewUsers = previewUserIds.length
    ? await users()
        .find({ _id: { $in: previewUserIds }, deletedAt: { $exists: false } })
        .toArray()
    : []
  const previewUserById = new Map(previewUsers.map((user) => [user._id.toHexString(), user]))

  return docs.map((doc) => {
    const activeMembers = activeMembersByTeam.get(doc._id.toHexString()) ?? []

    return {
      id: doc._id.toHexString(),
      name: doc.name,
      avatarUrl: doc.avatarUrl,
      memberCount: activeMembers.length,
      memberPreviews: activeMembers.slice(0, DISCOVERABLE_MEMBER_PREVIEWS).flatMap((member) => {
        const user = previewUserById.get(member.userId.toHexString())

        return user ? [{ name: user.name, avatarURL: user.avatarURL }] : []
      }),
    }
  })
}
