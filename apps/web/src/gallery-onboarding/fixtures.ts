// Adapted from the original onboarding gallery (6af8c0d0). This tab only.
import { computers } from './computers'
import { mac, user } from './samples'
import { mockTransport, noop } from './transport'
import type { TeamInvitation } from '../types'

export const entry = new URLSearchParams(location.search).get('step') || 'start'
export const devices = computers(
  entry === 'local'
    ? 'full_local_runtime'
    : ['bridge', 'denied'].includes(entry)
      ? 'device_bridge'
      : 'client_only',
)
export const invitation: TeamInvitation = {
  id: 'invite',
  teamId: 'studio',
  team: { id: 'studio', name: 'Studio Pagi' },
  inviterId: 'ana',
  invitedAt: new Date().toISOString(),
  inviteeEmail: user.email,
  role: 'EDITOR',
}
let origin = entry === 'login' ? 'https://demo.ngerti.in' : ''
Object.assign(window, {
  ngertiinDesktop: {
    projectDeviceId: async () => mac.deviceId,
    localRuntime: devices.localRuntime,
    workspaceServer: async (action: string, value?: string) => {
      if (action === 'save' && value) origin = value
      return Response.json({ origin, changed: false })
    },
    openExternal: async () => {},
  },
})
mockTransport({
  ...devices.methods,
  authSocialProviders: () => [],
  authEmailRequestCode: noop,
  authEmailVerifyCode: (email: string, code: string) => {
    if (code !== '246810') throw new Error('Use demo code 246810')
    user.email = email
    return user
  },
  atlasListDiscoverableTeams: () => [],
  atlasListProviderConnections: () => [],
  atlasGetApiUrl: () => origin,
  appSetNativeTheme: noop,
  updaterGetState: () => ({ kind: 'idle' }),
  changelogGetState: () => ({ kind: 'unavailable' }),
})
document.documentElement.classList.add('platform-darwin')
window.addEventListener('pagehide', devices.dispose, { once: true })
