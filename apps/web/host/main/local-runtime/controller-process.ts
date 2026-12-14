import { discoverModels } from './agent-models.ts'
import { HEALTHY_AFTER_MS, scheduleAgentRestart, userDir } from './controller-types.ts'
import { startOpenab } from './openab-start.ts'

import type { Agent, LocalAgentRun, LocalRuntimeControllerDeps } from './controller-types.ts'

export async function startAgentProcess(
  deps: LocalRuntimeControllerDeps,
  agent: Agent,
  run: LocalAgentRun,
  hooks: {
    sendStatus: () => void
    change: () => void
    sample: () => void
    restart: () => Promise<void>
  },
): Promise<void> {
  const bundle = deps.bundle()
  const adapter = bundle?.adapters[run.provider]

  if (!bundle || !adapter) return
  const process = deps.createProcess()
  const workspace = userDir(deps.dataDir(), run.userId, 'workspace')

  agent.process = process
  agent.runtime = await startOpenab(deps, process, run, { bundle, adapter, workspace })
  const startedAt = Date.now()

  if (!run.current()) {
    await process.stop()

    return
  }
  if (!agent.runtime) {
    scheduleAgentRestart(agent, run, hooks.restart)

    return
  }
  agent.error = undefined
  hooks.sendStatus()
  hooks.change()
  hooks.sample()
  agent.stopModelDiscovery?.()
  agent.stopModelDiscovery = discoverModels(deps, run, agent, workspace, hooks.sendStatus)
  process.onExit((code) => {
    if (!run.current() || agent.process !== process) return
    deps.log?.('local agent: openab exited', { provider: run.provider, code })
    agent.stopModelDiscovery?.()
    agent.stopModelDiscovery = undefined
    agent.runtime = null
    hooks.sendStatus()
    hooks.change()
    if (Date.now() - startedAt > HEALTHY_AFTER_MS) agent.restartAttempt = 0
    scheduleAgentRestart(agent, run, hooks.restart)
  })
}
