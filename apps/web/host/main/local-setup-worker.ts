import { createInterface } from 'node:readline'

import { configureLocalSetupHost } from './local-setup-host.ts'
import { approveLinkedSkill } from './local-setup-snapshot.ts'
import { readTeam, stateKey, teamKeys } from './local-setup-state.ts'
import { localSetupStatus, syncLocalSetup, syncLocalSetupAfter } from './local-setup-sync.ts'
import { setLocalSetupAutoSync, setLocalSetupFolders, startLocalSetupWatcher, stopLocalSetupWatcher } from './local-setup-watch.ts'
import { createLocalSetupWorkspaceTransport } from './local-setup-workspace-transport.ts'

type Bootstrap = { userId: string; dataDir: string; homeDir: string; origin: string; sessionCookie: string }

async function dispatch(raw: unknown): Promise<unknown> {
  if (!raw || typeof raw !== 'object' || !('action' in raw)) throw new Error('Invalid setup action')
  const action = raw as { action: string; teamId?: string; enabled?: boolean; folders?: string[]; name?: string; reviewed?: { relPath: string; realPath: string }[] }

  if (action.action === 'resume') {
    if (teamKeys().some((key) => readTeam(key).autoSync)) startLocalSetupWatcher()

    return null
  }
  const teamId = action.teamId

  if (!teamId || !/^[a-f0-9]{24}$/u.test(teamId)) throw new Error('Choose a workspace first')

  switch (action.action) {
    case 'status': return localSetupStatus(teamId)
    case 'sync': return syncLocalSetup(teamId)
    case 'sources': return readTeam(await stateKey(teamId)).sources ?? {}
    case 'auto-sync':
      if (typeof action.enabled !== 'boolean') throw new Error('Invalid sync preference')
      await setLocalSetupAutoSync(teamId, action.enabled)

      return null
    case 'folders':
      if (!Array.isArray(action.folders) || !action.folders.every((folder) => typeof folder === 'string')) throw new Error('Invalid folders')

      return setLocalSetupFolders(teamId, action.folders)
    case 'approve-links':
      if (typeof action.name !== 'string' || !Array.isArray(action.reviewed)) throw new Error('Invalid skill review')
      await approveLinkedSkill(teamId, action.name, action.reviewed)

      return syncLocalSetupAfter(teamId)
    default: throw new Error('Unknown setup action')
  }
}

// Only the Tauri host starts this worker. Its fixed loopback workspace transport
// follows the verified account passed in the private bootstrap pipe.
const input = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity })
const lines = input[Symbol.asyncIterator]()
const first = await lines.next()

if (first.done) process.exit(0)
const bootstrap = JSON.parse(first.value) as Bootstrap
const origin = new URL(bootstrap.origin)

if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.origin !== bootstrap.origin || !bootstrap.userId || !bootstrap.dataDir || !bootstrap.homeDir || !bootstrap.sessionCookie) process.exit(1)
configureLocalSetupHost({
  dataDir: () => bootstrap.dataDir,
  homeDir: () => bootstrap.homeDir,
  userId: async () => bootstrap.userId,
  transport: createLocalSetupWorkspaceTransport((path, init) => {
    const headers = new Headers(init.headers)

    headers.set('cookie', bootstrap.sessionCookie)

    return fetch(new URL(path, origin), { ...init, headers, redirect: 'error' }).then((response) => {
      if (response.status === 401) {
        stopLocalSetupWatcher()
        input.close()
      }

      return response
    })
  }),
})

try {
  for await (const line of lines) {
    try {
      const result = await dispatch(JSON.parse(line))

      process.stdout.write(`${JSON.stringify({ ok: true, result: result ?? null })}\n`)
    } catch (error) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Setup action failed' })}\n`)
    }
  }
} finally {
  stopLocalSetupWatcher()
  input.close()
}
