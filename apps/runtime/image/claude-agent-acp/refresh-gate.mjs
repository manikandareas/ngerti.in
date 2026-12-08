// Expiry-aware cross-process refresh gate per CLAUDE_CONFIG_DIR.
//
// Standard `claude auth login --claudeai` stores a single-use rotating refresh token.
// When multiple Claude Code sessions share one CLAUDE_CONFIG_DIR and hit expiry together
// (parallel cold-starts or concurrent turns on long-lived sessions), letting all of them
// refresh concurrently can race into `invalid_grant` and sign the runtime out.
//
// This gate never reads or refreshes OAuth tokens itself: it inspects only the numeric
// `claudeAiOauth.expiresAt` timestamp in `<configDir>/.credentials.json`. While the token
// is comfortably valid (>99% of calls), it takes the lock-free fast path. Near or past
// expiry, it serializes behind `<configDir>/.ngertiin-refresh.lock` so the first session
// lets the official `claude` CLI complete the refresh, and queued sessions re-check
// `expiresAt` and proceed in parallel once refreshed.
import { randomBytes as ngertiinGateRandomBytes } from 'node:crypto'
import {
  mkdirSync as ngertiinGateMkdir,
  readFileSync as ngertiinGateReadFile,
  rmSync as ngertiinGateRm,
  statSync as ngertiinGateStat,
  writeFileSync as ngertiinGateWriteFile,
} from 'node:fs'
import { join as ngertiinGateJoin } from 'node:path'

export const CLAUDE_REFRESH_BUFFER_MS = 5 * 60_000
export const CLAUDE_REFRESH_LOCK_STALE_MS = 30_000
export const CLAUDE_REFRESH_WAIT_TIMEOUT_MS = 20_000
export const CLAUDE_REFRESH_HOLD_TIMEOUT_MS = 15_000
const CLAUDE_REFRESH_LOCK_NAME = '.ngertiin-refresh.lock'

/** True when `<configDir>/settings.json` configures an API key (which never uses OAuth refresh). */
function ngertiinGateUsesApiKey(configDir) {
  try {
    const settings = JSON.parse(ngertiinGateReadFile(ngertiinGateJoin(configDir, 'settings.json'), 'utf8'))
    return typeof settings?.env?.ANTHROPIC_API_KEY === 'string' && Boolean(settings.env.ANTHROPIC_API_KEY)
  } catch {
    return false
  }
}

/**
 * Reads only the numeric `claudeAiOauth.expiresAt` timestamp (epoch ms) from
 * `<configDir>/.credentials.json`. Never reads or returns any token value.
 * Returns null when the file is absent, unreadable, API-key backed, or has no numeric expiry.
 */
export function readClaudeExpiryMs(configDir) {
  if (typeof configDir !== 'string' || !configDir.trim()) return null
  if (ngertiinGateUsesApiKey(configDir)) return null
  try {
    const parsed = JSON.parse(ngertiinGateReadFile(ngertiinGateJoin(configDir, '.credentials.json'), 'utf8'))
    const expiresAt = parsed?.claudeAiOauth?.expiresAt
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= 0) return null
    return expiresAt
  } catch {
    return null
  }
}

export function needsClaudeRefresh(expiresAtMs, now = Date.now(), bufferMs = CLAUDE_REFRESH_BUFFER_MS) {
  return (
    typeof expiresAtMs === 'number' &&
    Number.isFinite(expiresAtMs) &&
    expiresAtMs > 0 &&
    now >= expiresAtMs - bufferMs
  )
}

function ngertiinGateSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function ngertiinGateProcessAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists under another UID; only ESRCH proves it is gone.
    return error?.code !== 'ESRCH'
  }
}

function ngertiinGateReadLockOwner(lockDir) {
  try {
    return JSON.parse(ngertiinGateReadFile(ngertiinGateJoin(lockDir, 'owner.json'), 'utf8'))
  } catch {
    return null
  }
}

function ngertiinGateReclaimStaleLock(lockDir, now, staleMs) {
  try {
    const owner = ngertiinGateReadLockOwner(lockDir)
    if (owner && typeof owner.acquiredAt === 'number') {
      const expired = now - owner.acquiredAt > staleMs
      const deadOwner = typeof owner.pid === 'number' && !ngertiinGateProcessAlive(owner.pid)
      if (expired || deadOwner) {
        ngertiinGateRm(lockDir, { recursive: true, force: true })
        return true
      }
      return false
    }
    const stat = ngertiinGateStat(lockDir)
    if (now - stat.mtimeMs > staleMs) {
      ngertiinGateRm(lockDir, { recursive: true, force: true })
      return true
    }
  } catch {
    /* Lock vanished concurrently; caller will retry mkdir. */
  }
  return false
}

function ngertiinGateReleaseOwnedLock(lockDir, nonce) {
  try {
    const owner = ngertiinGateReadLockOwner(lockDir)
    if (!owner || owner.nonce === nonce) {
      ngertiinGateRm(lockDir, { recursive: true, force: true })
    }
  } catch {
    /* Already removed or inaccessible. */
  }
}

/**
 * Acquires a short cross-process refresh gate for `configDir` only when its stored OAuth
 * `expiresAt` is expired or within `bufferMs`. Returns `null` on the lock-free fast path,
 * after another process refreshes while waiting, or on fail-open timeout.
 */
export async function acquireClaudeRefreshGate(configDir, options = {}) {
  const {
    bufferMs = CLAUDE_REFRESH_BUFFER_MS,
    staleMs = CLAUDE_REFRESH_LOCK_STALE_MS,
    waitTimeoutMs = CLAUDE_REFRESH_WAIT_TIMEOUT_MS,
    holdTimeoutMs = CLAUDE_REFRESH_HOLD_TIMEOUT_MS,
    pollIntervalMs = 80,
    watchIntervalMs = 200,
    logger,
    now = () => Date.now(),
  } = options

  const initialExpiresAt = readClaudeExpiryMs(configDir)
  if (!needsClaudeRefresh(initialExpiresAt, now(), bufferMs)) return null

  const lockDir = ngertiinGateJoin(configDir, CLAUDE_REFRESH_LOCK_NAME)
  const deadline = now() + waitTimeoutMs
  const nonce = ngertiinGateRandomBytes(12).toString('hex')
  let acquired = false

  while (!acquired) {
    try {
      ngertiinGateMkdir(lockDir, { mode: 0o700 })
      try {
        ngertiinGateWriteFile(
          ngertiinGateJoin(lockDir, 'owner.json'),
          JSON.stringify({ pid: process.pid, nonce, acquiredAt: now() }),
          { mode: 0o600 },
        )
      } catch {
        /* Metadata write is best-effort; dir mtime still bounds staleness. */
      }
      acquired = true
      break
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        logger?.error?.(`Claude refresh gate could not create lock in ${configDir}: ${error?.message ?? error}`)
        return null
      }
    }

    // Re-check expiry while waiting: if the current lock holder already finished refreshing,
    // we can proceed immediately without contending for the lock.
    const latestWhileWaiting = readClaudeExpiryMs(configDir)
    if (!needsClaudeRefresh(latestWhileWaiting, now(), bufferMs)) return null

    if (now() >= deadline) {
      logger?.error?.(`Claude refresh gate timed out after ${waitTimeoutMs}ms waiting for ${lockDir}; proceeding`)
      return null
    }

    if (!ngertiinGateReclaimStaleLock(lockDir, now(), staleMs)) {
      const jitter = Math.floor(Math.random() * Math.max(10, Math.floor(pollIntervalMs / 2)))
      await ngertiinGateSleep(pollIntervalMs + jitter)
    }
  }

  // Double-check after acquiring the lock: another process may have rotated the token right
  // before releasing it.
  const afterAcquireExpiresAt = readClaudeExpiryMs(configDir)
  if (!needsClaudeRefresh(afterAcquireExpiresAt, now(), bufferMs)) {
    ngertiinGateReleaseOwnedLock(lockDir, nonce)
    return null
  }

  let released = false
  let watchTimer = null
  let holdTimer = null
  const release = () => {
    if (released) return
    released = true
    if (watchTimer) {
      clearInterval(watchTimer)
      watchTimer = null
    }
    if (holdTimer) {
      clearTimeout(holdTimer)
      holdTimer = null
    }
    ngertiinGateReleaseOwnedLock(lockDir, nonce)
  }

  const armWatch = () => {
    if (released || watchTimer) return
    holdTimer = setTimeout(release, holdTimeoutMs)
    holdTimer.unref?.()
    watchTimer = setInterval(() => {
      const current = readClaudeExpiryMs(configDir)
      if (
        (typeof current === 'number' && current > afterAcquireExpiresAt) ||
        !needsClaudeRefresh(current, now(), bufferMs)
      ) {
        release()
      }
    }, watchIntervalMs)
    watchTimer.unref?.()
  }

  return {
    configDir,
    initialExpiresAt: afterAcquireExpiresAt,
    release,
    armWatch,
  }
}

function ngertiinRefreshGateReplaceOnce(source, anchor, replacement, what) {
  if (source.split(anchor).length !== 2) throw new Error(`Expected one Claude ${what}.`)
  return source.replace(anchor, () => replacement)
}

export function patchClaudeRefreshGate(source) {
  const abortAnchor = '        // Handle abort controller from meta options\n'
  const initCatchAnchor = '                throw error;\n            }\n            // Shared with the per-turn guard, so "warn once" spans the whole session.'
  const createCatchAnchor = '        catch (error) {\n            this.discardUnregisteredQuery(q, input, settingsManager);\n            throw error;\n        }'
  const sessionRecordAnchor = '                fileChangeAuditSupport,\n            };'
  const promptAnchor = '        const userMessage = promptToClaude(params);\n'

  let patched = ngertiinRefreshGateReplaceOnce(
    source,
    abortAnchor,
    `        const ngertiinInitRefreshLease = await acquireClaudeRefreshGate(env.CLAUDE_CONFIG_DIR, { logger: this.logger });\n        ngertiinInitRefreshLease?.armWatch();\n${abortAnchor}`,
    'refresh-gate session create handoff',
  )
  patched = ngertiinRefreshGateReplaceOnce(
    patched,
    initCatchAnchor,
    `                throw error;\n            }\n            finally {\n                ngertiinInitRefreshLease?.release();\n            }\n            // Shared with the per-turn guard, so "warn once" spans the whole session.`,
    'refresh-gate init release handoff',
  )
  patched = ngertiinRefreshGateReplaceOnce(
    patched,
    createCatchAnchor,
    `        catch (error) {\n            ngertiinInitRefreshLease?.release();\n            this.discardUnregisteredQuery(q, input, settingsManager);\n            throw error;\n        }`,
    'refresh-gate create catch handoff',
  )
  patched = ngertiinRefreshGateReplaceOnce(
    patched,
    sessionRecordAnchor,
    `                fileChangeAuditSupport,\n                ngertiinConfigDir: env.CLAUDE_CONFIG_DIR,\n            };`,
    'refresh-gate session configDir record',
  )
  patched = ngertiinRefreshGateReplaceOnce(
    patched,
    promptAnchor,
    `        const ngertiinPromptRefreshLease = await acquireClaudeRefreshGate(session.ngertiinConfigDir, { logger: this.logger });\n        ngertiinPromptRefreshLease?.armWatch();\n${promptAnchor}`,
    'refresh-gate prompt handoff',
  )
  return patched
}
