import { LOCAL_AGENT_PROVIDERS } from './agent-cli.ts'
import { LOCAL_AGENT_NAMES as NAMES } from './providers.ts'

import type { AgentCliStatus } from './agent-cli.ts'
import type { LocalRuntimeController } from './controller.ts'

export function createHostReporter(
  label: string,
  current: () => LocalRuntimeController | undefined,
) {
  let lastSummary = ''

  return function report(): void {
    const controller = current()

    if (!controller) return
    const { agents } = controller.state()
    const lines = LOCAL_AGENT_PROVIDERS.map((provider) => {
      const agent = agents[provider]
      let detail = 'starting…'

      if (agent.online && agent.cli?.installed && !agent.cli.loggedIn)
        detail = 'not signed in; run `ngertiin agent` in a terminal to sign in'
      else if (agent.online) detail = 'online'
      else if (agent.error) detail = agent.error
      else if (!agent.available) detail = 'not bundled for this computer'

      return `  ${NAMES[provider]}: ${detail}`
    })
    const summary = lines.join('\n')

    if (summary === lastSummary) return
    lastSummary = summary
    console.log(`${new Date().toLocaleTimeString()} ${label}\n${summary}`)
  }
}

export function watchCliSignIn(controller: LocalRuntimeController, stopped: () => boolean) {
  setInterval(() => {
    const { agents, instances = [] } = controller.state()
    const needsRefresh = (cli: AgentCliStatus | null) =>
      cli?.installed === true &&
      (!cli.loggedIn ||
        (cli.credentialExpiresAt && Date.parse(cli.credentialExpiresAt) <= Date.now()))
    const signedOut = LOCAL_AGENT_PROVIDERS.filter((p) => {
      const { online, cli } = agents[p]

      return online && needsRefresh(cli)
    })

    // Added agents follow their own provider's refresh, which also probes every instance.
    const instanceSignedOut = instances.some(({ cli }) => needsRefresh(cli))

    if (!stopped() && (signedOut.length || instanceSignedOut))
      void controller.refresh(false, signedOut)
  }, 30_000)
}
