import { chatBlock } from '@/lib/claude-code-preview/chat-eligibility'
import { z } from 'zod'

import { startBotOnboarding } from '@/lib/agent/bot-onboarding'
import { botAvatarSchema } from '@/lib/agent/bot-avatars'
import { agentConversations } from '@/lib/agent/db/shared'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { sessionConfigPickSchema } from '@/lib/claude-code-preview/session-config-options'
import { liveChief, syncChiefProfile } from '@/lib/agent/chief-store'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { actOnBriefing, briefingItems } from '@/lib/agent/proactive-actions'
import { patchProactiveSettings, proactiveView } from '@/lib/agent/proactive-settings'
import {
  assertHarnessCanUseConnection,
  requireHarnessConnection,
  requireProviderAccess,
} from '@/lib/agent/providers'
import {
  requireRuntimeInstance,
  withRuntimeReadiness,
} from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

async function signedOwner(c: Context<{ Variables: AuthVariables }>) {
  if (!c.get('sessionId')) throw new AppError(403, 'forbidden', 'A signed-in owner is required.')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(403, 'forbidden', 'Workspace membership is required.')

  return { ownerId: c.get('userId'), teamId }
}

agent.get('/proactive', async (c) => {
  const scope = await signedOwner(c)
  const timeZone = c.req.query('timeZone')?.slice(0, 100)
  const locale = c.req.query('locale')?.slice(0, 35)

  return c.json(await proactiveView(scope, { timeZone, locale }))
})

agent.patch('/proactive', async (c) => {
  const scope = await signedOwner(c)
  const body = z
    .object({
      expectedRevision: z.number().int().positive(),
      timeZone: z.string().min(1).max(100).optional(),
      activeHours: z
        .object({ from: z.number().int(), until: z.number().int() })
        .strict()
        .optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null))

  if (!body.success || (!body.data.timeZone && !body.data.activeHours))
    throw new AppError(
      400,
      'invalid_request',
      'Supply a settings revision and communication hours or time zone.',
    )

  return c.json(await patchProactiveSettings(scope, body.data))
})

agent.get('/proactive/messages/:channelId/:messageId', async (c) => {
  const scope = await signedOwner(c)

  return c.json(await briefingItems(scope, c.req.param('channelId'), c.req.param('messageId')))
})

agent.post('/proactive/messages/:channelId/:messageId', async (c) => {
  const scope = await signedOwner(c)
  const body = z
    .object({
      index: z.number().int().nonnegative(),
      action: z.enum(['open', 'stop', 'confirm', 'remove', 'not_urgent']),
      revision: z.number().int().positive().optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null))

  if (!body.success)
    throw new AppError(400, 'invalid_request', 'Choose a valid briefing item and action.')

  return c.json(
    await actOnBriefing(
      scope,
      c.req.param('channelId'),
      c.req.param('messageId'),
      body.data.index,
      body.data.action,
      body.data.revision,
    ),
  )
})

// Explicit local runtime selection only. Binding an identity or importing history never starts a model.
agent.post('/proactive/introduction', async (c) => {
  const scope = await signedOwner(c)
  const parsed = z
    .object({
      expectedChiefRevision: z.number().int().positive(),
      runtimeId: z.string().min(1).max(320).optional(),
      firstBot: z
        .object({
          name: z
            .string()
            .trim()
            .min(1)
            .max(32)
            .regex(/^[^\r\n]+$/),
          avatar: botAvatarSchema,
          initialSessionConfig: sessionConfigPickSchema.optional(),
        })
        .strict()
        .optional(),
      providerConnectionId: z.string().min(1).max(320).optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null))

  if (!parsed.success)
    throw new AppError(400, 'invalid_request', 'Choose a runtime for the current Chief of Staff.')
  const body = parsed.data
  const binding = await liveChief(scope)

  if (!binding || binding.owner.chiefRevision !== body.expectedChiefRevision)
    throw new AppError(409, 'chief_changed', 'The Chief of Staff changed.')
  const { bot, dm } = binding
  const needsIntro = bot.botOnboarding === 'pending'

  const profile = body.firstBot
  const runtimeId = body.runtimeId
  if (!runtimeId && (!profile || body.providerConnectionId || profile.initialSessionConfig))
    throw new AppError(400, 'invalid_request', 'Choose a runtime for the current Chief of Staff.')
  if (profile && !needsIntro) return c.json({ started: false })
  if (!needsIntro && bot.runtimeId) return c.json({ started: false })
  if (
    (bot.runtimeId && bot.runtimeId !== body.runtimeId) ||
    ((bot.runtimeId || bot.providerConnectionId) &&
      bot.providerConnectionId !== body.providerConnectionId)
  )
    throw new AppError(409, 'runtime_changed', 'Use the runtime selected for this Bot.')
  const resolveRuntime = async (runtimeId: string) => {
    const [instance] = await withRuntimeReadiness(scope.teamId, [
      await requireRuntimeInstance(scope.teamId, runtimeId, scope.ownerId),
    ])

    if (!instance)
      throw new AppError(409, 'runtime_offline', 'Choose an available private runtime.')
    requireHarnessConnection(instance.provider, body.providerConnectionId)
    const source = body.providerConnectionId
      ? await requireProviderAccess(scope.ownerId, scope.teamId, body.providerConnectionId, 'use')
      : undefined
    if (source) assertHarnessCanUseConnection(source.connection, instance.provider)
    const reason = chatBlock(instance, 'private', source && { ...source, canUse: true })
    if (reason)
      throw new AppError(409, reason, 'Choose an available account on a private computer.')
    const pick = profile?.initialSessionConfig
    const settings =
      pick && Object.keys(pick).length
        ? await offeredSessionConfig(
            (model) =>
              runtimeModelCatalog(
                scope.teamId,
                runtimeId,
                model,
                scope.ownerId,
                body.providerConnectionId,
              ),
            pick,
            true,
          )
        : undefined
    if (
      settings &&
      Object.entries(pick ?? {}).some(
        ([key, value]) => value !== settings.kept[key as keyof typeof settings.kept],
      )
    )
      throw new AppError(
        409,
        'model_unavailable',
        'The selected model settings are no longer available.',
      )
    return {
      runtimeId: instance.id,
      runtimeLabel: instance.label,
      agentRuntime: instance.provider,
      ...(settings ? { initialSessionConfig: settings.kept } : {}),
      ...(body.providerConnectionId ? { providerConnectionId: body.providerConnectionId } : {}),
    }
  }
  const placement = runtimeId ? await resolveRuntime(runtimeId) : {}
  const bound = await updateConversationSettings(
    {
      userId: scope.ownerId,
      teamId: scope.teamId,
      sessionId: bot.sessionId,
      chiefPrivate: true,
      chiefRevision: body.expectedChiefRevision,
      isChiefOfStaff: true,
      botOnboarding: bot.botOnboarding ?? { $exists: false },
      runtimeId: bot.runtimeId ?? { $exists: false },
      providerConnectionId: bot.providerConnectionId ?? { $exists: false },
    },
    {
      $set: {
        ...placement,
        ...(profile
          ? { title: profile.name, avatar: profile.avatar, firstBotGreeting: true as const }
          : {}),
      },
    },
    { actorId: scope.ownerId, via: 'placement' },
  )

  if (!bound.matchedCount || !needsIntro) return c.json({ started: false })
  if (profile) {
    await syncChiefProfile(scope.ownerId, bot.sessionId)
    await agentConversations().updateOne(
      {
        sessionId: dm.sessionId,
        userId: scope.ownerId,
        teamId: scope.teamId,
        chiefDestination: true,
        chiefPrivate: true,
        agentSessionIds: [bot.sessionId],
      },
      { $set: { title: profile.name } },
    )
  }
  if (!runtimeId) return c.json({ started: false })

  return c.json(
    await startBotOnboarding(
      scope.ownerId,
      scope.teamId,
      bot.sessionId,
      dm.sessionId,
      body.expectedChiefRevision,
    ),
  )
})
