import { CONNECTOR_INFO_LABELS } from '../../../lib/app-routes/types.ts'
import { connectorParentRef } from '../../../lib/connectorScopeCrumb.ts'

import type { ConnectorDetailRef, ConnectorInfoProvider } from '../../../lib/app-routes/types.ts'
import type { ConnectorParentKind } from '../../../lib/connectorScopeCrumb.ts'
import type { Scope } from '../../../types'

/** The connector-info provider behind each parent kind. Databases are left
 *  out: their detail is per engine, and the scope does not name the engine. */
const PARENT_INFO_PROVIDERS: Partial<Record<ConnectorParentKind, ConnectorInfoProvider>> = {
  'onprem-cluster': 'onprem-k8s',
  'aws-account': 'aws',
  'gcp-project': 'gcp',
  'azure-subscription': 'azure',
  'cloudflare-account': 'cloudflare',
  'linode-account': 'linode',
  'hetzner-account': 'hetzner',
  'tencent-account': 'tencent',
  'aliyun-account': 'aliyun',
  'volcengine-account': 'volcengine',
  'betterstack-integration': 'betterstack',
  'uptime-kuma-instance': 'uptime-kuma',
  'tailscale-client': 'tailscale',
  'zeabur-provider': 'zeabur',
}

/** The Connectors detail for the connector a resource scope hangs off, or
 *  null when there is none to name (the Connectors list then opens). */
export function connectorDetailForScope(scope: Scope): ConnectorDetailRef | null {
  const parent = connectorParentRef(scope)
  const provider = parent ? PARENT_INFO_PROVIDERS[parent.kind] : undefined

  if (!parent || !provider) return null

  return { provider, connectorId: parent.id, name: CONNECTOR_INFO_LABELS[provider] }
}
