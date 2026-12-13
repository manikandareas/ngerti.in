import { workspaceDesktopBridge } from './workspace-oauth.ts'

async function setup<T>(action: string, teamId?: string, input?: Record<string, unknown>): Promise<T> {
  const bridge = workspaceDesktopBridge()?.localSetup

  if (!bridge) throw new Error('Open Ngertiin Desktop to sync this computer’s setup.')

  return await bridge({ action, teamId, ...input }) as T
}

export const workspaceLocalSetup = {
  localSetupStatus: (teamId) => setup('status', teamId),
  localSetupSync: (teamId) => setup('sync', teamId),
  localSetupApproveLinks: (teamId, name, reviewed) => setup('approve-links', teamId, { name, reviewed }),
  localSetupSetAutoSync: (teamId, enabled) => setup('auto-sync', teamId, { enabled }),
  localSetupSetFolders: (teamId, folders) => setup('folders', teamId, { folders }),
  localSetupSources: (teamId) => setup('sources', teamId),
} satisfies Pick<Window['api'],
  'localSetupStatus' | 'localSetupSync' | 'localSetupApproveLinks' | 'localSetupSetAutoSync' | 'localSetupSetFolders' | 'localSetupSources'
>

let resumed = false

export function resumeWorkspaceLocalSetup() {
  if (resumed || !workspaceDesktopBridge()?.localSetup) return
  resumed = true
  void setup('resume').catch(() => { resumed = false })
}
