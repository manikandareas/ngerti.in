import { ObjectId as MongoObjectId } from 'mongodb'
import { extractEmailDomain, isPublicEmailDomain } from '@/lib/email-domains'
import { mapTeam, teams } from '@/lib/identity/shared'
import { addUserToTeam } from '@/lib/identity/team-enrollment'
import type { NgertiinTeamDoc } from '@/lib/identity/shared'
import type { NgertiinTeam } from '@/lib/identity/types'
import type { ObjectId } from 'mongodb'

export type JoinTeamByEmailDomainResult =
  | { kind: 'joined'; team: NgertiinTeam }
  | { kind: 'team_not_found' }
  | { kind: 'not_allowed' }
  | { kind: 'already_member' }

function classifyFailedJoin(
  team: NgertiinTeamDoc | null,
  userObjectId: ObjectId,
): Exclude<JoinTeamByEmailDomainResult, { kind: 'joined' }> {
  if (!team) return { kind: 'team_not_found' }
  if (team.members.some((member) => member.userId.equals(userObjectId) && !member.deletedAt)) {
    return { kind: 'already_member' }
  }

  return { kind: 'already_member' }
}

export async function joinTeamByEmailDomain(
  teamId: string,
  userId: string,
  email: string,
): Promise<JoinTeamByEmailDomainResult> {
  if (!MongoObjectId.isValid(teamId) || !MongoObjectId.isValid(userId)) {
    return { kind: 'team_not_found' }
  }
  const domain = extractEmailDomain(email)

  if (!domain || isPublicEmailDomain(domain)) return { kind: 'not_allowed' }

  const team = await teams().findOne({
    _id: new MongoObjectId(teamId),
    deletedAt: { $exists: false },
  })

  if (!team) return { kind: 'team_not_found' }
  if (!(team.allowedEmailDomains ?? []).includes(domain)) return { kind: 'not_allowed' }

  const userObjectId = new MongoObjectId(userId)
  const isActiveMember = team.members.some(
    (member) => member.userId.equals(userObjectId) && !member.deletedAt,
  )

  if (isActiveMember) return { kind: 'already_member' }

  // addUserToTeam only pushes when no active membership exists, so a
  // concurrent join deduplicates here rather than double-inserting. It only
  // reports success/failure, though, so distinguish "lost the race to another
  // join" from "team was deleted meanwhile".
  const added = await addUserToTeam(teamId, userId, 'EDITOR')

  if (!added) {
    const still = await teams().findOne({
      _id: new MongoObjectId(teamId),
      deletedAt: { $exists: false },
    })

    return classifyFailedJoin(still, userObjectId)
  }
  const joined = await teams().findOne({
    _id: new MongoObjectId(teamId),
    deletedAt: { $exists: false },
  })

  if (!joined) return { kind: 'team_not_found' }

  return { kind: 'joined', team: mapTeam(joined) }
}
