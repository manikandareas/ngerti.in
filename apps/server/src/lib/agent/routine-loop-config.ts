import { z } from 'zod'

const interval = z.number().int().min(1).max(31_536_000)

export const loopScheduleSchema = z
  .strictObject({
    intervalSeconds: interval,
    selfPaced: z.strictObject({ maxIntervalSeconds: interval.optional() }).optional(),
    maxRuns: z.number().int().min(1).max(10_000).optional(),
    until: z
      .strictObject({
        artifactName: z
          .string()
          .regex(/^[^/\\\r\n]{1,160}$/u)
          .refine((name) => !name.includes('\0'))
          .refine((name) => name !== '.' && name !== '..'),
        exactText: z.string().min(1).max(16_384),
      })
      .optional(),
  })
  .refine(
    (schedule) =>
      (schedule.selfPaced?.maxIntervalSeconds ?? schedule.intervalSeconds) >=
      schedule.intervalSeconds,
    {
      message: 'The maximum interval must be at least the starting interval',
      path: ['selfPaced', 'maxIntervalSeconds'],
    },
  )

export type LoopSchedule = z.infer<typeof loopScheduleSchema>
export type LoopProgress = {
  runs: number
  budgetUsed: number
  reason?: 'condition_met' | 'run_limit' | 'safety_limit'
  condition?: 'matched' | 'missing' | 'mismatch' | 'unavailable'
}
export type LoopPacing = { digest: string; delaySeconds: number }
