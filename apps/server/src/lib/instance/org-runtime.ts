// `single_org` provisioning: binds the compose `org-runtime` container to the
// org as an ordinary team runtime, through the same registry an admin uses.
import { config } from '@/config'
import { probeExternalRuntimeProvider } from '@/lib/claude-code-preview/runtime-provider-probe'
import { registerTeamRuntime, runtimes } from '@/lib/claude-code-preview/runtime-registry'
import { rotateRuntimeKeys } from '@/lib/claude-code-preview/runtime-registry-credentials'
import { logError, logEvent } from '@/lib/observability'

import { isSingleOrg, primaryTeam } from './policy'

const RETRY_MS = 30_000

/** `http://org-runtime.ngertiin.svc:8080` → `ws://org-runtime.ngertiin.svc:8080/acp`. */
export function orgRuntimeAcpUrl(httpUrl: string): string {
  const url = new URL(httpUrl)

  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = '/acp'

  return url.toString()
}

/** True once bound (or nothing to bind); false means try again later. */
export async function bindOrgRuntime(): Promise<boolean> {
  const { url, authKey } = config.orgRuntime

  if (!isSingleOrg() || !url || !authKey) return true
  const team = await primaryTeam()

  if (!team) return false // first-run: no org yet
  const teamId = team._id.toHexString()
  // Runtime ids in requests allow only [A-Za-z0-9_-]; the `org-runtime:` id of
  // earlier releases could never be picked for a chat, so it is replaced.
  const id = `org-runtime-${teamId}`

  await runtimes().deleteOne({ _id: `org-runtime:${teamId}`, teamId })
  const acpUrl = orgRuntimeAcpUrl(url)
  const existing = await runtimes().findOne({ _id: id, teamId }, { projection: { provider: 1 } })

  if (existing) {
    // Picks up an operator key rotation in `.env`, and the agent of a new image (Codex → Pi).
    await rotateRuntimeKeys(teamId, id, { authKey })
    const provider = await probeExternalRuntimeProvider(acpUrl, authKey)

    if (provider && provider !== existing.provider) {
      await runtimes().updateOne({ _id: id, teamId }, { $set: { provider, updatedAt: new Date() } })
      logEvent('info', 'instance.org_runtime.provider_changed', { teamId, provider })
    }

    return true
  }
  const provider = await probeExternalRuntimeProvider(acpUrl, authKey)

  if (!provider) return false // container still starting
  await registerTeamRuntime({
    id,
    teamId,
    userId: team.ownerID.toHexString(),
    url: acpUrl,
    provider,
    authKey,
    label: 'Org VPS Runtime',
  })
  logEvent('info', 'instance.org_runtime.bound', { teamId, provider })

  return true
}

/** Retries on boot until bound; returns a stop function. */
export function startOrgRuntimeBinding(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const tick = async () => {
    const done = await bindOrgRuntime().catch((err: unknown) => {
      logError('instance.org_runtime.bind_failed', err)

      return false
    })

    if (!done && !stopped) timer = setTimeout(() => void tick(), RETRY_MS)
  }

  void tick()

  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
