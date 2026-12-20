// `single_org` provisioning: binds the compose `org-runtime` container to the
// org as an ordinary team runtime, through the same registry an admin uses.
import { config } from '@/config'
import { loadOrgPiModels } from '@/lib/claude-code-preview/org-pi-catalog'
import { probeExternalRuntimeProvider } from '@/lib/claude-code-preview/runtime-provider-probe'
import {
  registerTeamRuntime,
  removeTeamRuntime,
  runtimes,
} from '@/lib/claude-code-preview/runtime-registry'
import {
  invalidateRuntimeSecretCache,
  rotateRuntimeKeys,
} from '@/lib/claude-code-preview/runtime-registry-credentials'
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
  const existing = await runtimes().findOne(
    { _id: id, teamId },
    { projection: { provider: 1, url: 1 } },
  )

  if (existing) {
    // Picks up an operator key rotation in `.env`, the agent of a new image (Codex → Pi),
    // and a runtime moved to another host (NGERTIIN_ORG_RUNTIME_URL).
    await rotateRuntimeKeys(teamId, id, { authKey })
    const provider = await probeExternalRuntimeProvider(acpUrl, authKey)

    // An upgrade restarts the runtime with the backend: ask again until it answers.
    if (!provider) return false
    if (provider !== existing.provider || acpUrl !== existing.url) {
      await runtimes().updateOne(
        { _id: id, teamId },
        { $set: { provider, url: acpUrl, updatedAt: new Date() } },
      )
      invalidateRuntimeSecretCache(teamId, id)
      logEvent('info', 'instance.org_runtime.updated', { teamId, provider, url: acpUrl })
    }

    if (provider === 'pi') await loadOrgPiModels(teamId, id)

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
  if (provider === 'pi') await loadOrgPiModels(teamId, id)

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

/** The compose `runtime` service of `single-owner-runtime`, retired in S4 (org-runtime replaces it). */
const RETIRED_SINGLE_OWNER_URL = 'ws://runtime.ngertiin.svc:8080/acp'

/** Removes team runtimes registered against the retired service: members saw them as active. Idempotent. */
export async function retireSingleOwnerRuntimes(): Promise<void> {
  const docs = await runtimes()
    .find({ url: RETIRED_SINGLE_OWNER_URL }, { projection: { _id: 1, teamId: 1 } })
    .toArray()

  for (const doc of docs) await removeTeamRuntime(doc.teamId, doc._id)
  if (docs.length)
    logEvent('info', 'backend.migration.single_owner_runtimes_removed', { runtimes: docs.length })
}
