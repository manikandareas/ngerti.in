import type {
  admitChannelTurn,
  claimAgentRunForSession,
  claimAgentRunOrEnqueue,
  hasActiveAgentRunForSession,
} from '@/routes/agent/run-registry'
import type { launchQueuedChatTurn } from '@/routes/agent/session-queue-turn'
import type { runAgentForTrigger } from '@/routes/agent/trigger-run'

export type TurnRunner = {
  admitChannelTurn: typeof admitChannelTurn
  claimAgentRunForSession: typeof claimAgentRunForSession
  claimAgentRunOrEnqueue: typeof claimAgentRunOrEnqueue
  hasActiveAgentRunForSession: typeof hasActiveAgentRunForSession
  launchQueuedChatTurn: typeof launchQueuedChatTurn
  runAgentForTrigger: typeof runAgentForTrigger
}

// Only the two launchers can dispatch back into a channel. Wire them when the
// router is assembled. Admission is also used independently by queue workers.
type Launchers = Pick<TurnRunner, 'runAgentForTrigger' | 'launchQueuedChatTurn'>
let defaults: Launchers | undefined
let installed: Partial<TurnRunner> | null = null

export function bindTurnRunner(runner: Launchers) {
  defaults = runner
}

function resolve<K extends keyof Launchers>(name: K): Launchers[K] {
  const implementation = installed?.[name] ?? defaults?.[name]

  if (!implementation) throw new Error('Agent turn runner is not initialized.')

  return implementation
}

// Resolve at dispatch time so per-test overrides work regardless of import order.
export const turnRunner: TurnRunner = {
  admitChannelTurn: async (...args) =>
    (installed?.admitChannelTurn ?? (await import('@/routes/agent/run-registry')).admitChannelTurn)(
      ...args,
    ),
  claimAgentRunForSession: async (...args) =>
    (
      installed?.claimAgentRunForSession ??
      (await import('@/routes/agent/run-registry')).claimAgentRunForSession
    )(...args),
  claimAgentRunOrEnqueue: async (...args) =>
    (
      installed?.claimAgentRunOrEnqueue ??
      (await import('@/routes/agent/run-registry')).claimAgentRunOrEnqueue
    )(...args),
  hasActiveAgentRunForSession: async (...args) =>
    (
      installed?.hasActiveAgentRunForSession ??
      (await import('@/routes/agent/run-registry')).hasActiveAgentRunForSession
    )(...args),
  launchQueuedChatTurn: async (...args) => resolve('launchQueuedChatTurn')(...args),
  runAgentForTrigger: async (...args) => resolve('runAgentForTrigger')(...args),
}

/**
 * Test-only. Call from `beforeEach` — omitted methods fall through to the real
 * implementation, so a suite installs only what it asserts on.
 */
export function installTurnRunner(fake: Partial<TurnRunner>): void {
  installed = fake
}

/** Test-only. Restores every method to the real implementation. */
export function resetTurnRunner(): void {
  installed = null
}
