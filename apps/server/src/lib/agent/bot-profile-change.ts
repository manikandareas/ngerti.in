import { z } from 'zod'
import { botAvatarSchema } from './bot-avatars'
import { ownedBot, requireChief, updateManagedBot } from './bot-management'
import { updateThread } from './thread-bridge'
import type { ThreadActor } from './thread-bridge'

export const profile = {
  name: z.string().trim().min(1).max(120).optional(),
  avatar: botAvatarSchema.optional(),
  instructions: z.string().trim().max(8000).optional(),
  runtimeId: z.string().min(1).max(320).optional(),
  model: z.string().min(1).max(500).optional(),
  effort: z.string().min(1).max(100).optional(),
  fullAccess: z.literal(false).optional(),
}

export async function changeBot(
  actor: ThreadActor,
  id: string,
  input: z.infer<z.ZodObject<typeof profile>>,
) {
  await requireChief(actor)
  await ownedBot(actor, id)
  const { name, avatar, instructions, ...settings } = input
  const patch = {
    ...(name === undefined ? {} : { title: name }),
    ...(avatar === undefined ? {} : { avatar }),
    ...(instructions === undefined ? {} : { instructions }),
  }

  const hasSettings = [
    settings.runtimeId,
    settings.model,
    settings.effort,
    settings.fullAccess,
  ].some((value) => value !== undefined)

  if (!Object.keys(patch).length && !hasSettings) throw new Error('No changes provided.')
  const changed = []

  try {
    if (Object.keys(patch).length) changed.push(await updateManagedBot(actor, id, patch))
    if (hasSettings) changed.push(await updateThread(actor, id, settings))

    return { ok: true, changes: changed }
  } catch (error) {
    return {
      ok: false,
      changes: changed,
      error:
        error instanceof Error
          ? error.message
          : 'Change failed. Read the Bot to reconcile its settings.',
    }
  }
}
