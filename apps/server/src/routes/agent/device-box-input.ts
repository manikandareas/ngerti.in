import { z } from 'zod'

// Boxes: cloud machines made for the caller, listed and driven as their devices.

export const deviceParam = z.object({ deviceId: z.string().trim().min(1).max(128) })
export const boxAccessSchema = z.object({
  everyone: z.boolean(),
  userIds: z.array(z.string().trim().min(1).max(64)).max(500),
})
export const boxCreateSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  teamId: z.string().trim().min(1).max(64).optional(),
  /** One of the sizes the Boxes section lists; the smallest when left out. */
  vcpus: z.number().int().min(1).max(1024).optional(),
  /** Whom it is shared with besides its creator and the admins; no one when left out. */
  access: boxAccessSchema.optional(),
  instaboxAccountId: z.string().trim().min(1).max(64).optional(),
})

/** Unnamed Boxes count up: "Computer 1", "Computer 2", … after the highest the caller has. */
export function nextBoxLabel(labels: string[]): string {
  const taken = labels
    .map((label) => /^Computer (\d+)$/u.exec(label)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number)

  return `Computer ${String(Math.max(0, ...taken) + 1)}`
}
