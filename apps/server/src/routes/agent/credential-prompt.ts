import { appendDeviceLines } from './credential-prompt-sections'
import { selectAgentCredentials } from './credential-prompt-selection'

import type { AgentCredentialAccessSelection } from './credential-prompt-selection'
import type { AgentCredentialOptions } from './types'

export function renderAgentCredentialPrompt(
  access: AgentCredentialAccessSelection | undefined,
  options: AgentCredentialOptions,
  _teamId: string | undefined,
): string {
  const lines = [
    '## Connections and computers',
    'Only use connections and computers authorized for this conversation. Use connector_list to discover selected app connections, and connector_search_tools to find their capabilities. Use list_credentials for other selected credentials. Never request or expose raw secrets in chat. If the required connection is not selected, ask the user to select it.',
  ]

  appendDeviceLines(lines, selectAgentCredentials(access, options).devices)

  return lines.join('\n')
}
