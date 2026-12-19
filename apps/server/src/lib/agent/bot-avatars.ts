import { z } from 'zod'
import {
  encodePixelAvatar,
  parsePixelAvatar,
  resolvePixelAvatar,
} from '../../../../../packages/pixel-avatar/recipe.ts'

// The bot-avatar catalog, by name (the file in each client without `.svg`).
// Keep in step with apps/web/src/lib/botAvatars.ts: same order, append only.
export const BOT_AVATARS = [
  '01-vermeer-girl',
  '02-leonardo',
  '03-mona-lisa',
  '04-venus',
  '05-rembrandt',
  '06-beethoven',
  '07-ada',
  '08-socrates',
  '09-frida',
  '10-van-gogh',
  '11-mozart',
  '12-newton',
  '13-shakespeare',
  '14-napoleon',
  '15-cleopatra',
  '16-athena',
  '17-the-scream',
  '18-american-gothic',
  '19-the-fifer',
  '20-son-of-man',
  '21-the-milkmaid',
  '22-lady-with-an-ermine',
  '23-girl-with-peaches',
  '24-the-blue-boy',
  '25-infanta',
  '26-the-swing',
  '27-the-astronomer',
  '28-the-sleeping-gypsy',
  '29-amelia-earhart',
] as const

export const pixelRecipeSchema = z
  .string()
  .max(256)
  .regex(/^pixel-v1:/)
  .refine((value) => parsePixelAvatar(value) !== null)

export const botAvatarSchema = z.union([z.enum(BOT_AVATARS), pixelRecipeSchema])
// Older clients could set future catalog names at this endpoint.
export const botAvatarPatchSchema = z.union([
  z.string().regex(/^\d{2}-[a-z0-9-]{1,40}$/),
  pixelRecipeSchema,
])
export type BotAvatar = z.infer<typeof botAvatarSchema>

// The tints a Bot's character may sit on, by name; clients own the colors.
// `none` (or no value) keeps the character on no background.
export const BOT_AVATAR_BACKGROUNDS = [
  'none',
  'sand',
  'peach',
  'rose',
  'lilac',
  'sky',
  'mint',
  'sage',
  'slate',
] as const

export type BotAvatarBackground = (typeof BOT_AVATAR_BACKGROUNDS)[number]

/** Every new Bot stores a full deterministic recipe. */
export function derivedAvatar(sessionId: string): BotAvatar {
  return encodePixelAvatar(resolvePixelAvatar(sessionId))
}
