import { isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'

import { isProactiveRoutine, proactiveDedupeKey } from '../proactive'
import { isSessionRoutine } from '../trigger-db-types'

import type { CreateTriggerInput, TriggerCallerContext } from './shared'

export function validateCreateTriggerShape(
  input: CreateTriggerInput,
  ctx?: Pick<TriggerCallerContext, 'source'>,
): void {
  if (
    input.timeZone !== undefined &&
    ((input.triggerType !== 'cron' && input.triggerType !== 'heartbeat') ||
      !isValidTimeZone(input.timeZone))
  )
    throw new AppError(
      400,
      'invalid_request',
      'timeZone must be an IANA zone for a cron or heartbeat Trigger',
    )
  // Only the server creates a Bot's proactive Routine; the key exempts it from quota.
  if (
    isProactiveRoutine(input) &&
    (ctx?.source !== 'automation' ||
      input.triggerType !== 'heartbeat' ||
      input.dedupeKey !== proactiveDedupeKey(input.targetSessionId))
  )
    throw new AppError(400, 'invalid_request', 'This dedupeKey prefix is reserved')
  if (
    input.triggerType !== 'cron' &&
    input.triggerType !== 'webhook' &&
    !isSessionRoutine(input.triggerType)
  ) {
    throw new AppError(
      400,
      'invalid_request',
      'triggerType must be "cron", "webhook", "heartbeat" or "loop"',
    )
  }
}
