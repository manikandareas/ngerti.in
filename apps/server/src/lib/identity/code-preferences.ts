import { ObjectId } from 'mongodb'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { users } from './shared'
import { tokenTeamScope } from './token-team-scope'

export const codePreferencesSchema = z.object({ automaticTitles: z.boolean() }).strict()

export async function automaticCodeTitles(userId: string) {
  const user = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { _id: 1, automaticCodeTitles: 1 } },
  )

  return !!user && user.automaticCodeTitles !== false
}

export async function codeAccountPreferences(
  userId: string,
  input?: z.infer<typeof codePreferencesSchema>,
) {
  if (tokenTeamScope())
    throw new AppError(403, 'account_required', 'Sign in to manage account preferences.')
  if (!input) return { automaticTitles: await automaticCodeTitles(userId) }
  const result = await users().updateOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { $set: { automaticCodeTitles: input.automaticTitles, updatedAt: new Date() } },
  )

  if (!result.matchedCount)
    throw new AppError(401, 'unauthorized', 'Account is no longer available.')

  return input
}
