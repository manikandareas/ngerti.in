import {
  agentConversationCredentialsBodySchema,
  agentConversationCredentialsPathSchema,
  agentConversationCredentialsResponseSchema,
  agentCredentialOptionsQuerySchema,
  agentCredentialOptionsSchema,
  agentSessionIdentitySchema,
} from './agent-schemas'
import { agentSessionPathSchema } from './paths'

import type { ApiOperation } from '../registry'

export const agentCredentialOperations = [
  {
    operationId: 'agent.credentialOptions',
    method: 'get',
    path: '/agent/credential-options',
    tags: ['Agent credentials'],
    summary: 'List selectable agent credentials',
    description:
      'List the app connections, personal credentials, and computers available to the current user.',
    auth: 'bearer',
    querySchema: agentCredentialOptionsQuerySchema,
    responseSchema: agentCredentialOptionsSchema,
  },
  {
    operationId: 'agent.conversationCredentials.update',
    method: 'patch',
    path: '/agent/conversations/{sessionId}/credentials',
    tags: ['Agent credentials'],
    summary: 'Update conversation credentials',
    description:
      'Persist the connections, credentials, and computers authorized for an agent conversation.',
    auth: 'bearer',
    pathSchema: agentConversationCredentialsPathSchema,
    requestSchema: agentConversationCredentialsBodySchema,
    responseSchema: agentConversationCredentialsResponseSchema,
  },
  {
    operationId: 'agentSessions.get',
    method: 'get',
    path: '/agent-sessions/{sessionId}',
    tags: ['Agent sessions'],
    summary: 'Get agent session identity',
    description: 'Verify an agent session token and return its subject identity.',
    auth: 'bearer',
    pathSchema: agentSessionPathSchema,
    responseSchema: agentSessionIdentitySchema,
  },
] as const satisfies readonly ApiOperation[]
