import { Hono } from 'hono'

import { canUseAllowList } from '@/lib/byos/access'
import { parseObjectId } from '@/lib/objectid'
import { logError } from '@/lib/observability'
import { teamByosBindings } from '@/models'
import { publicView as instaboxAccountView } from '@/routes/instabox-accounts'

import type { TeamAuthVariables } from '@/middleware/auth'

export const teamConnectorsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

// One malformed binding (e.g. a document written before its connector's schema
// changed) must not fail the whole connectors listing.
export function connectorViews<T, V>(
  connector: string,
  items: T[] | undefined,
  view: (item: T) => V,
): V[] {
  return (items ?? []).flatMap((item) => {
    try {
      return [view(item)]
    } catch (error) {
      logError('connectors.view_failed', error, { connector })

      return []
    }
  })
}

teamConnectorsRoutes.get('/', async (c) => {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { instaboxAccounts: 1, githubInstallations: 1, linearWorkspaces: 1 } },
  )

  return c.json({
    aws: [],
    gcp: [],
    cloudflare: [],
    linode: [],
    hetzner: [],
    tencent: [],
    aliyun: [],
    volcengine: [],
    azure: [],
    huawei: [],
    vanta: [],
    secureframe: [],
    sonarqube: [],
    notion: [],
    onprem: [],
    upstash: [],
    resend: [],
    trello: [],
    posthog: [],
    plaud: [],
    betterstack: [],
    uptimeKuma: [],
    tailscale: [],
    zeabur: [],
    github: connectorViews(
      'github',
      doc?.githubInstallations?.filter((row) =>
        canUseAllowList(row.access?.memberAllowList, c.get('userId')),
      ),
      ({ id, installationId, accountLogin, accountType, accountId, targetType }) => ({
        id: id.toHexString(),
        installationId,
        accountLogin,
        accountType,
        accountId,
        targetType,
      }),
    ),

    gitlab: [],
    grafana: [],
    linear: connectorViews(
      'linear',
      doc?.linearWorkspaces?.filter((row) =>
        canUseAllowList(row.access?.memberAllowList, c.get('userId')),
      ),
      ({ id, label, workspaceId, workspaceName, organizationUrlKey, accountName, scope }) => ({
        id: id.toHexString(),
        label,
        workspaceId,
        workspaceName,
        organizationUrlKey,
        accountName,
        scope,
      }),
    ),

    jira: [],
    asana: [],
    sentry: [],
    instabox: connectorViews('instabox', doc?.instaboxAccounts, instaboxAccountView),
    discord: null,
    slack: {
      installation: null,
      oauthAvailable: false,
      linkedChannels: { count: 0, grantWorkspaces: [] },
    },
    lark: { installation: null },
  })
})
