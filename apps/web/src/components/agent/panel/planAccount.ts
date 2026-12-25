import type { CloudSummary } from '../../../api/cloud'
import type { RuntimeInstance } from '../../../types/runtime'

const COMING = new Set(['provisioning', 'ready', 'running'])

/**
 * Ngertiin AI as a picker entry while the workspace lists no Computer for it. A message sent
 * with it waits for the private Computer, so it names a payer and never a runtime.
 */
export function planAccount(summary: CloudSummary | undefined): RuntimeInstance | undefined {
  const offer = summary?.offer

  if (!offer || !summary.actions.managedAI) return
  if (!summary.actions.provision && !COMING.has(summary.computer?.state ?? '')) return

  return {
    id: `plan#key:${offer.connectionId}`,
    provider: 'pi',
    label: 'Ngertiin AI',
    status: 'active',
    kind: 'managed',
    computerPending: true,
    apiKeyOf: {
      managed: true,
      runtimeId: '',
      connectionId: offer.connectionId,
      scope: 'personal',
    },
    createdAt: '',
  }
}

/** The plan's entry joins the picker only until its Computer brings the real one. */
export function withPlanAccount(
  options: RuntimeInstance[],
  plan: RuntimeInstance | undefined,
): RuntimeInstance[] {
  return plan && !options.some((option) => option.apiKeyOf?.managed) ? [...options, plan] : options
}

/** The chosen entry, or the same plan account after its Computer came or went. */
export function chosenAccount(options: RuntimeInstance[], id: string) {
  const [, connectionId] = id.split('#key:')

  return (
    options.find((option) => option.id === id) ??
    options.find(
      ({ apiKeyOf }) => apiKeyOf?.managed === true && apiKeyOf.connectionId === connectionId,
    )
  )
}
