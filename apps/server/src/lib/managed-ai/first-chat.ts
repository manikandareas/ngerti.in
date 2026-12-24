import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { liveChief } from '@/lib/agent/chief-store'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { chatBlock } from '@/lib/claude-code-preview/chat-eligibility'
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'
import { authorize, sameSeat, stale, unavailable } from '@/lib/entitlements/scope'
import { cloudSummary } from '@/lib/entitlements/summary'
import { AppError } from '@/lib/errors'
import { requireManagedCredit } from '@/lib/metering/holds'

import { managedCatalog, managedRuntime } from './catalog'
import { checkManagedPlacement, managedSource } from './connection'

import type { Audience } from '@/lib/agent/chief-store'
import type { ProviderConnection } from '@/lib/agent/providers/types'
import type { Member } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const offerSelection = z
  .object({
    connectionId: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    version: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()

export async function selectManagedOffer(
  scope: Audience,
  selection: z.infer<typeof offerSelection>,
) {
  const summary = await cloudSummary({ teamId: scope.teamId, userId: scope.ownerId })

  if (
    !summary.actions.managedAI ||
    summary.revision !== selection.revision ||
    summary.offer?.connectionId !== selection.connectionId ||
    summary.offer.version !== selection.version
  )
    throw stale()

  return { ...selection, selectionId: randomUUID() }
}

async function requireFirstChatMachine(
  tx: Transaction,
  member: Member,
  selected: z.infer<typeof offerSelection>,
  { runtimeId, allocationId, generation }: NonNullable<ProviderConnection['managed']>,
) {
  const { seat, period } = await authorize(tx, member, selected.revision, 'cloud')
  const machine = await cloudStore().allocations.findOne(
    {
      _id: allocationId,
      generation,
      live: true,
      state: 'ready',
      desired: 'running',
      quarantinedAt: { $exists: false },
      hardStop: { $gt: tx.now },
      modelPayer: 'cloud',
    },
    { session: tx.session },
  )

  if (
    !machine ||
    !sameSeat(machine, seat) ||
    machine.periodId !== period._id ||
    machine.revision !== selected.revision ||
    managedRuntime(machine) !== runtimeId ||
    managedCatalog(seat)?.version !== selected.version
  )
    throw stale()
  await requireManagedCredit(tx, period)
}

// Selecting an offer is free. Only a real owner-authored post can consume it,
// and only on an already assigned, online Computer. Provisioning is separate.
export async function bindManagedChief(
  scope: Audience,
  channelId: string,
  selectionId: string,
  messageId: string,
) {
  const { teamId, ownerId: userId } = scope
  const connection = await managedSource(userId, teamId)

  if (!connection?.managed)
    throw new AppError(
      409,
      'cloud_capacity_unavailable',
      'The private Computer is not ready. Your draft was kept.',
    )
  const placement = connection.managed
  const { runtimeId } = placement

  checkManagedPlacement(connection, runtimeId)
  // The allocation can be ready before Pi reports its presence. Missing
  // from this member's catalog does not mean their selected account is gone.
  const runtimes = await listOwnLocalRuntimes(teamId, userId)
  const instance = runtimes.find((runtime) => runtime.id === runtimeId)

  if (!instance || chatBlock(instance, 'private', { connection, canUse: true }))
    throw new AppError(
      409,
      'runtime_offline',
      'Your draft was kept. Try again when your private Computer is online.',
    )
  await cloudTransaction(async (tx) => {
    const current = await liveChief(scope, tx.session)

    if (current?.dm.sessionId !== channelId) throw unavailable()
    const { bot } = current
    const selected = bot.managedOffer

    if (
      bot.managedFirstPost?.selectionId === selectionId &&
      bot.managedFirstPost.id === messageId &&
      bot.providerConnectionId === connection.connectionId &&
      bot.runtimeId === runtimeId
    )
      return
    if (
      selected?.selectionId !== selectionId ||
      bot.runtimeId ||
      bot.providerConnectionId ||
      bot.botOnboarding !== 'pending' ||
      selected.connectionId !== connection.connectionId
    )
      throw stale()
    await requireFirstChatMachine(tx, { teamId, userId }, selected, placement)
    const saved = await updateConversationSettings(
      {
        sessionId: bot.sessionId,
        userId,
        teamId,
        isChiefOfStaff: true,
        chiefPrivate: true,
        chiefRevision: current.owner.chiefRevision,
        botOnboarding: 'pending',
        'managedOffer.selectionId': selectionId,
        runtimeId: { $exists: false },
        providerConnectionId: { $exists: false },
      },
      {
        $set: {
          runtimeId,
          runtimeLabel: instance.label,
          agentRuntime: 'pi',
          providerConnectionId: selected.connectionId,
          botOnboarding: 'completed',
          managedFirstPost: { selectionId, id: messageId },
        },
        $unset: { managedOffer: '', firstBotGreeting: '' },
      },
      { actorId: userId, via: 'placement' },
      tx.session,
    )

    if (!saved.matchedCount) throw stale()
  })
}
