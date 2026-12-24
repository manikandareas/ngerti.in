import { cloudApiOperations } from './cloud'
import { conversationSettingsApiOperations } from './conversation-settings'
import { credentialApiOperations } from './credentials'
import { feedbackApiOperations } from './feedback'
import { oauthApiOperations } from './oauth'
import { planGetOperation } from './plans'
import { triggerHistoryApiOperations } from './trigger-history'

export const atlasApiOperations = [
  ...credentialApiOperations,
  ...conversationSettingsApiOperations,
  planGetOperation,
  ...feedbackApiOperations,
  ...oauthApiOperations,
  ...triggerHistoryApiOperations,
  ...cloudApiOperations,
] as const

export { assertApiOperationSchemas, byOperationId, routePathForMount } from './registry'
export type { ApiOperation, ApiAuth, HttpMethod } from './registry'
