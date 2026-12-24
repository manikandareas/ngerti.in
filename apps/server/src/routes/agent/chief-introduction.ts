import { z } from 'zod'

import { botAvatarSchema } from '@/lib/agent/bot-avatars'
import { syncChiefProfile } from '@/lib/agent/chief-store'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  assertHarnessCanUseConnection,
  requireHarnessConnection,
  requireProviderAccess,
} from '@/lib/agent/providers'
import { chatBlock } from '@/lib/claude-code-preview/chat-eligibility'
import {
  requireRuntimeInstance,
  withRuntimeReadiness,
} from '@/lib/claude-code-preview/runtime-catalog'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { sessionConfigPickSchema } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { isManagedConnection } from '@/lib/managed-ai/catalog'
import { offerSelection, selectManagedOffer } from '@/lib/managed-ai/first-chat'

import type { Audience, liveChief } from '@/lib/agent/chief-store'

type Chief = NonNullable<Awaited<ReturnType<typeof liveChief>>>
export const introduction = z
  .object({
    expectedChiefRevision: z.number().int().positive(),
    runtimeId: z.string().min(1).max(320).optional(),
    managedOffer: offerSelection.optional(),
    expectedSelectionId: z.string().uuid().optional(),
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

type Introduction = z.infer<typeof introduction>
type Offer = Awaited<ReturnType<typeof selectManagedOffer>>

function requireOfferSelection(body: Introduction, bot: Chief['bot']) {
  const { runtimeId, firstBot: profile } = body
  const needsIntro = bot.botOnboarding === 'pending'

  if (body.providerConnectionId && isManagedConnection(body.providerConnectionId))
    throw new AppError(
      400,
      'managed_turn_required',
      'Select the managed offer before sending your first message.',
    )
  if (
    body.managedOffer &&
    (runtimeId ||
      body.providerConnectionId ||
      profile?.initialSessionConfig ||
      bot.runtimeId ||
      !needsIntro)
  )
    throw new AppError(409, 'runtime_changed', 'Review the selected account.')
  if (body.expectedSelectionId !== bot.managedOffer?.selectionId)
    throw new AppError(409, 'runtime_changed', 'Review the selected account.')
}

async function selectedOffer(scope: Audience, body: Introduction, bot: Chief['bot']) {
  const { runtimeId, firstBot: profile } = body

  requireOfferSelection(body, bot)
  const offer = body.managedOffer ? await selectManagedOffer(scope, body.managedOffer) : undefined

  if (
    !runtimeId &&
    ((!profile && !offer) || body.providerConnectionId || profile?.initialSessionConfig)
  )
    throw new AppError(400, 'invalid_request', 'Choose a runtime for the current Chief of Staff.')

  return offer
}

function requireSameRuntime(body: Introduction, bot: Chief['bot']) {
  if (
    (bot.runtimeId && bot.runtimeId !== body.runtimeId) ||
    ((bot.runtimeId || bot.providerConnectionId) &&
      bot.providerConnectionId !== body.providerConnectionId)
  )
    throw new AppError(409, 'runtime_changed', 'Use the runtime selected for this Bot.')
}

async function initialConfig(scope: Audience, body: Introduction, runtimeId: string) {
  const pick = body.firstBot?.initialSessionConfig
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

  return settings
}

async function resolveRuntime(scope: Audience, body: Introduction, runtimeId: string) {
  const [instance] = await withRuntimeReadiness(scope.teamId, [
    await requireRuntimeInstance(scope.teamId, runtimeId, scope.ownerId),
  ])

  if (!instance) throw new AppError(409, 'runtime_offline', 'Choose an available private runtime.')
  requireHarnessConnection(instance.provider, body.providerConnectionId)
  const source = body.providerConnectionId
    ? await requireProviderAccess(scope.ownerId, scope.teamId, body.providerConnectionId, 'use')
    : undefined

  if (source) assertHarnessCanUseConnection(source.connection, instance.provider)
  const reason = chatBlock(instance, 'private', source && { ...source, canUse: true })

  if (reason) throw new AppError(409, reason, 'Choose an available account on a private computer.')
  const settings = await initialConfig(scope, body, runtimeId)

  return {
    runtimeId: instance.id,
    runtimeLabel: instance.label,
    agentRuntime: instance.provider,
    ...(settings ? { initialSessionConfig: settings.kept } : {}),
    ...(body.providerConnectionId ? { providerConnectionId: body.providerConnectionId } : {}),
  }
}

function clearPriorSelection(
  offer: Offer | undefined,
  bot: Chief['bot'],
): Pick<Parameters<typeof updateConversationSettings>[1], '$unset'> {
  if (offer) return { $unset: { firstBotGreeting: '' } }
  if (bot.managedOffer) return { $unset: { managedOffer: '' } }

  return {}
}

function introductionFilter(
  scope: Audience,
  bot: Chief['bot'],
  body: Introduction,
): Parameters<typeof updateConversationSettings>[0] {
  return {
    userId: scope.ownerId,
    teamId: scope.teamId,
    sessionId: bot.sessionId,
    chiefPrivate: true,
    chiefRevision: body.expectedChiefRevision,
    isChiefOfStaff: true,
    botOnboarding: bot.botOnboarding ?? { $exists: false },
    'managedOffer.selectionId': body.expectedSelectionId ?? { $exists: false },
    runtimeId: bot.runtimeId ?? { $exists: false },
    providerConnectionId: bot.providerConnectionId ?? { $exists: false },
  }
}

export async function saveIntroduction(scope: Audience, binding: Chief, body: Introduction) {
  const { bot, dm } = binding
  const { runtimeId, firstBot: profile } = body
  const needsIntro = bot.botOnboarding === 'pending'
  const offer = await selectedOffer(scope, body, bot)

  if (!needsIntro && (profile || bot.runtimeId)) return false
  requireSameRuntime(body, bot)
  const placement = runtimeId ? await resolveRuntime(scope, body, runtimeId) : {}
  const bound = await updateConversationSettings(
    introductionFilter(scope, bot, body),
    {
      $set: {
        ...placement,
        ...(offer ? { managedOffer: offer } : {}),
        ...(profile
          ? {
              title: profile.name,
              avatar: profile.avatar,
              ...(!offer ? { firstBotGreeting: true as const } : {}),
            }
          : {}),
      },
      ...clearPriorSelection(offer, bot),
    },
    { actorId: scope.ownerId, via: 'placement' },
  )

  if (!bound.matchedCount && (offer || bot.managedOffer))
    throw new AppError(409, 'runtime_changed', 'Review the selected account.')
  if (!bound.matchedCount || !needsIntro) return false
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

  return Boolean(runtimeId)
}
