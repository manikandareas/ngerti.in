import { t } from '../i18n/index.ts'
import { AGENT_PROVIDER } from '../types/runtime.ts'

import type { LocalRuntimeSummary, RuntimeInstance, RuntimeTargetRef } from '../types/runtime.ts'

export type ThisComputer = { userId: string; deviceId: string } | null

/** Local: this computer. Remote: another computer. Cloud: VPS / team-hosted runtimes. */
export type AgentTier = 'local' | 'remote' | 'cloud'

type NamedAgent = {
  id?: string
  label: string
  kind?: 'managed' | 'external' | 'development' | 'local'
  local?: LocalRuntimeSummary
  ref?: Pick<RuntimeTargetRef, 'kind' | 'ownerId' | 'deviceId'>
}

function computerRef(agent: NamedAgent): { userId: string; deviceId: string } | null {
  if (agent.local) return { userId: agent.local.ownerUserId, deviceId: agent.local.deviceId }
  if (agent.ref?.ownerId && agent.ref.deviceId) {
    return { userId: agent.ref.ownerId, deviceId: agent.ref.deviceId }
  }

  return null
}

/** Whether an agent runs on an always-on VPS / cloud runtime rather than a personal laptop. */
export function isVpsRuntime(agent: NamedAgent): boolean {
  if (agent.ref?.kind === 'vps_org') return true
  if (agent.local?.box) return true
  if (agent.kind === 'managed' || agent.kind === 'external') return true

  return !computerRef(agent) && agent.kind !== 'development'
}

/**
 * Whether a computer is this one. A device id names the machine, not the account: one machine
 * signed in with two accounts is two computers, and only the one signed in here is this one.
 */
export function isThisComputer(
  here: ThisComputer,
  computer: { userId?: string; deviceId?: string } | null | undefined,
): boolean {
  return Boolean(here && computer?.userId === here.userId && computer.deviceId === here.deviceId)
}

export function agentTier(agent: NamedAgent, owner: ThisComputer): AgentTier {
  if (agent.ref?.kind === 'vps_org') return 'cloud'
  const ref = computerRef(agent)

  if (!ref) return 'cloud'

  return isThisComputer(owner, ref) ? 'local' : 'remote'
}

/**
 * The one name for an agent everywhere it is shown.
 */
export function agentName(agent: NamedAgent, _owner: ThisComputer): string {
  return agent.label
}

/** Keep the harness name short during setup without hiding a choice of accounts or computers. */
export function setupRuntimeName(runtime: RuntimeInstance, choices: readonly RuntimeInstance[]) {
  if (!runtime.local || runtime.apiKeyOf) return runtime.label

  const harness = AGENT_PROVIDER[runtime.provider].label
  const others = choices.filter(
    (choice) =>
      choice.id !== runtime.id && choice.provider === runtime.provider && !choice.apiKeyOf,
  )

  if (!others.length) {
    if (runtime.local.apiKey) return `${harness} · ${t('API key')}`
    if (runtime.local.customProvider) return `${harness} · ${t('Custom provider')}`
    return runtime.local.accountLabel ?? runtime.local.agentLabel ?? harness
  }
  if (others.some((choice) => choice.local?.deviceId !== runtime.local?.deviceId))
    return runtime.label

  return runtime.local.accountLabel ?? runtime.local.agentLabel ?? harness
}

export type AgentTierGroup<T> = { tier: AgentTier; title: string; agents: T[] }

/** Picker sections in display order; empty sections are left out. */
export function groupAgentsByTier<T extends NamedAgent>(
  agents: readonly T[],
  _owner: ThisComputer,
): AgentTierGroup<T>[] {
  return agents.length ? [{ tier: 'local' as const, title: '', agents: [...agents] }] : []
}

type SelectableAgent = NamedAgent & {
  status: 'active' | 'disabled'
  notReady?: boolean
  provider?: string
}

/** Why an agent cannot take a turn now: listed greyed out with this, never chosen. */
export function unavailable(agent: NamedAgent): string | null {
  if (agent.local?.online === false) return t('Offline')
  if (agent.local?.signedIn === false) return t('Signed out')

  return null
}

function listable(agent: SelectableAgent): boolean {
  return agent.status === 'active' && !agent.notReady
}

/** The one rule for an agent a conversation can run on: listed, and not unavailable. */
export function usable(agent: SelectableAgent): boolean {
  return listable(agent) && !unavailable(agent)
}

/** The picker lists these; the unavailable ones it shows but does not offer. */
export function listedAgents<T extends SelectableAgent>(agents: readonly T[]): T[] {
  return agents.filter(listable)
}

// Always-on VPS runtimes come first for standalone tasks and routines, followed by
// this computer, and finally other computers.
function defaultPreferenceRank(agent: SelectableAgent, owner: ThisComputer): number {
  if (isVpsRuntime(agent)) return 0
  if (agentTier(agent, owner) === 'local') return agent.provider === 'claude-code' ? 1 : 2

  return 3
}

/**
 * A new standalone conversation defaults to an available VPS runtime rather than a
 * sleeping laptop; among equally preferred runtimes, the one with the most quota left
 * wins, unknown counting as full.
 */
export function defaultAgent<T extends SelectableAgent & { id: string }>(
  agents: readonly T[],
  owner: ThisComputer,
  usedPercent: (agent: T) => number | undefined = () => undefined,
): T | undefined {
  let best: T | undefined
  let bestRank: [number, number] = [Infinity, Infinity]

  for (const agent of agents) {
    if (!usable(agent)) continue
    const rank: [number, number] = [defaultPreferenceRank(agent, owner), usedPercent(agent) ?? 0]

    if (rank[0] < bestRank[0] || (rank[0] === bestRank[0] && rank[1] < bestRank[1])) {
      best = agent
      bestRank = rank
    }
  }

  return best
}

/** The agent a new chat starts on: the last one picked while it can still run, else the default. */
export function newChatAgent<T extends SelectableAgent & { id: string }>(
  agents: readonly T[],
  lastPickedId: string | undefined,
  owner: ThisComputer,
  usedPercent?: (agent: T) => number | undefined,
): T | undefined {
  const last = agents.find((agent) => agent.id === lastPickedId)

  return last && usable(last) ? last : defaultAgent(agents, owner, usedPercent)
}
