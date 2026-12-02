import { agentCredentialOperations } from './credentials/operations-agent'

import type { ApiOperation } from './registry'

export { agentCredentialSelectionSchema } from './credentials/agent-schemas'
export { gcpCloudRunServicePathSchema } from './credentials/paths'

export const credentialApiOperations = [
  ...agentCredentialOperations,
] as const satisfies readonly ApiOperation[]
