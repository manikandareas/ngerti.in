import { Hono } from 'hono'
import { z } from 'zod'

import { isTimeZone } from '@/lib/agent/agent-stats-time'
import { conversationChangesBody, onConversationChange } from '@/lib/agent/conversation-changes'
import { onPrivateReplies } from '@/lib/agent/dm-reply-events'
import { boxUsageView } from '@/lib/agent/devices/box-instabox-limit'
import { listBoxUsageHistory } from '@/lib/agent/devices/box-usage-history'
import { usageNames } from '@/lib/agent/usage-names'
import { USAGE_BUCKETS, USAGE_DIMENSIONS, queryTeamUsage } from '@/lib/agent/usage-query'
import { getTeamUsageSeries } from '@/lib/agent/usage-summary'
import { QUOTA_HISTORY_RANGES } from '@/lib/claude-code-preview/runtime-quota-history'
import { isCloud } from '@/lib/instance/cloud'
import { membershipEpoch, onRemoval } from '@/lib/entitlements/membership'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import { requireTeamMember } from '@/middleware/auth'
import { SSE_HEARTBEAT_INTERVAL_MS } from '@/routes/agent/constants'
import { createProviderRoutes } from '@/routes/agent/routes-providers'
import { agentTriggersRoutes } from '@/routes/agent-triggers'
import { composioConnectorRoutes } from '@/routes/composio-connectors'
import { fileTransfersRoutes } from '@/routes/file-transfers'
import { googleOAuthClientRoutes } from '@/routes/google-oauth-client'
import { instaboxAccountsRoutes } from '@/routes/instabox-accounts'
import { instructionsRoutes } from '@/routes/instructions'
import { knowledgeRoutes } from '@/routes/knowledge'
import { composioRoutes, personalCredentialTokenRoutes } from '@/routes/personal-credentials'
import { runtimeFallbackRoutes } from '@/routes/runtime-fallback'
import { sidebarFavoritesRoutes } from '@/routes/sidebar-favorites'
import { teamConnectorsRoutes } from '@/routes/team-connectors'
import { teamSkillsRoutes } from '@/routes/team-skills'
import { registerAgentRuntimeRoutes } from '@/routes/teams/agent-runtimes'
import { registerBindingShareRoutes } from '@/routes/teams/binding-share'
import { boxBillingRoutes } from '@/routes/teams/box-billing'
import {
  registerClaudeCodeRuntimeRoutes,
  registerExternalRuntimeRoute,
} from '@/routes/teams/claude-code-runtimes'
import {
  dispatchConversationTeamApi,
  requireUserOrConversationAuth,
} from '@/routes/teams/conversation-auth'
import { registerTeamInvitationRoutes } from '@/routes/teams/invitations'
import { registerTeamManagementRoutes } from '@/routes/teams/management'
import { registerTeamMigrationRoutes } from '@/routes/teams/migration'
import { registerTeamImportRoutes } from '@/routes/teams/migration-import'
import { registerTeamsRootRoutes } from '@/routes/teams/root'
import { voiceTranscriptionsRoutes } from '@/routes/voice-transcriptions'
import { websiteCredentials, credentialAccess } from '@/routes/website-credentials'

import { cloudRoutes } from './teams/cloud'
import { registerRuntimeLoginRoutes } from './teams/runtime-login'
import { registerSignInRequestRoutes } from './teams/sign-in-requests'

import type { UsageDimension } from '@/lib/agent/usage-query'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

export const teamsRoutes = new Hono<{ Variables: ConversationTeamAuthVariables }>()
teamsRoutes.use('*', requireUserOrConversationAuth)

registerTeamsRootRoutes(teamsRoutes)
registerTeamImportRoutes(teamsRoutes)

// `a,b` lists: the dimensions to group by, and each dimension's allowed values.
const csv = z
  .string()
  .max(4000)
  .transform((value) => value.split(',').filter(Boolean))
const usageQuerySchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    detail: z.literal('cost').optional(),
    bucket: z.enum(USAGE_BUCKETS).optional(),
    timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone').optional(),
    groupBy: csv.pipe(z.array(z.enum(USAGE_DIMENSIONS)).max(3)).default(''),
    ...Object.fromEntries(USAGE_DIMENSIONS.map((dimension) => [dimension, csv.optional()])),
  })
  .refine(({ from, to }) => from < to && to.getTime() - from.getTime() <= 400 * 86_400_000, {
    message: 'The range must run forward and span at most 400 days',
  })

const teamScoped = new Hono<{
  Variables: TeamAuthVariables & ConversationTeamAuthVariables
}>()

teamScoped.use('*', requireTeamMember())
teamScoped.use('*', dispatchConversationTeamApi)

registerTeamManagementRoutes(teamScoped)
registerTeamMigrationRoutes(teamScoped)
registerBindingShareRoutes(teamScoped)
registerTeamInvitationRoutes(teamScoped)
registerAgentRuntimeRoutes(teamScoped)
registerExternalRuntimeRoute(teamScoped)
registerRuntimeLoginRoutes(teamScoped)
registerSignInRequestRoutes(teamScoped)
registerClaudeCodeRuntimeRoutes(teamScoped, 'codex')
registerClaudeCodeRuntimeRoutes(teamScoped)

teamScoped.get('/usage', async (c) =>
  c.json(
    await getTeamUsageSeries(c.get('teamId'), {
      userId: c.get('userId'),
      teamRole: c.get('teamRole'),
    }),
  ),
)
// Which of the team's conversations changed, as they change, for the chats on screen (#3523):
// each member hears only of the ones they may read.
teamScoped.get('/agent-changes', async (c) => {
  const teamId = c.get('teamId')
  const userId = c.get('userId')
  const epoch = isCloud() ? await membershipEpoch(teamId, userId) : null

  if (isCloud() && epoch === null) return c.body(null, 403)
  const body = conversationChangesBody({
    teamId,
    viewerId: userId,
    subscribe: (id, listener, end) => {
      const off = onConversationChange(id, listener, end)
      const stopReplies = onPrivateReplies(id, userId, listener)
      const revoke = isCloud() ? onRemoval(id, userId, end) : undefined

      return () => {
        revoke?.()
        stopReplies()
        off()
      }
    },
    verifyEveryChange: isCloud(),
    isMember: async () => epoch === null
      ? (await getTeamMembership(userId, teamId)) !== null
      : (await membershipEpoch(teamId, userId)) === epoch,
    heartbeatMs: SSE_HEARTBEAT_INTERVAL_MS,
  })

  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
})
// The team's token usage, grouped and filtered by any dimension; names follow the viewer's role.
teamScoped.get('/usage/query', zv('query', usageQuerySchema), async (c) => {
  const { from, to, detail, bucket, timeZone, groupBy, ...rest } = c.req.valid('query')
  // The schema spreads the dimension lists in, so their keys are lost to the type.
  const lists: Partial<Record<UsageDimension, string[]>> = rest
  const filters = Object.fromEntries(
    USAGE_DIMENSIONS.flatMap((dimension) => {
      const values = lists[dimension]

      return values?.length ? [[dimension, values]] : []
    }),
  )

  const viewer = { userId: c.get('userId'), teamRole: c.get('teamRole') }
  const query = { from, to, detail, bucket, timeZone, groupBy, filters, viewerId: viewer.userId }
  const rows = await queryTeamUsage(c.get('teamId'), query)

  return c.json({ rows, names: await usageNames(c.get('teamId'), viewer, groupBy, rows) })
})
// Read-only compatibility for saved dashboard scripts and older desktop clients.
teamScoped.get('/billing/usage', async (c) =>
  c.json(
    await getTeamUsageSeries(c.get('teamId'), {
      userId: c.get('userId'),
      teamRole: c.get('teamRole'),
    }),
  ),
)
// The team's Box vCPU limit and use, for the Boxes section.
teamScoped.get('/box-usage', async (c) => c.json(await boxUsageView(c.get('teamId'))))
teamScoped.route('/cloud', cloudRoutes)
teamScoped.route('/box-billing', boxBillingRoutes())
teamScoped.get(
  '/box-usage/history',
  zv(
    'query',
    z.object({
      range: z
        .enum(Object.keys(QUOTA_HISTORY_RANGES) as [keyof typeof QUOTA_HISTORY_RANGES])
        .default('1d'),
    }),
  ),
  async (c) => c.json(await listBoxUsageHistory(c.get('teamId'), c.req.valid('query').range)),
)
teamScoped.route('/favorites', sidebarFavoritesRoutes)
teamScoped.route('/providers', createProviderRoutes())
teamScoped.route('/runtime-fallbacks', runtimeFallbackRoutes)
teamScoped.route('/instructions', instructionsRoutes)
teamScoped.route('/voice-transcriptions', voiceTranscriptionsRoutes)

teamScoped.route('/agent-triggers', agentTriggersRoutes)
teamScoped.route('/knowledge', knowledgeRoutes)
teamScoped.route('/instabox-accounts', instaboxAccountsRoutes)
teamScoped.route('/website-credentials', websiteCredentials)
teamScoped.route('/credential-access', credentialAccess)
teamScoped.route('/personal-credentials', personalCredentialTokenRoutes)
teamScoped.route('/composio', composioRoutes)
teamScoped.route('/composio-connectors', composioConnectorRoutes)
teamScoped.route('/google-oauth-client', googleOAuthClientRoutes)
teamScoped.route('/connectors', teamConnectorsRoutes)
teamScoped.route('/file-transfers', fileTransfersRoutes)
teamScoped.route('/skills', teamSkillsRoutes)

teamsRoutes.route('/:teamId', teamScoped)
