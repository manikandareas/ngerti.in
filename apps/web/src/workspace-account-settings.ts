import { isValidUserInfo } from '../host/auth-status.ts'
import { request } from './workspace-request.ts'

import type { Pairing, PairingStatus, SignInSession } from './types/team.ts'

async function profile(path: string, method: string, body?: unknown) {
  const user = await request<unknown>(path, method, body)

  if (!isValidUserInfo(user)) throw new Error('Malformed profile response')

  return user
}

// The profile and session contracts are the same as electron/auth/profile.ts
// and electron/atlas/sessions.ts; the workspace gateway supplies the session.
export const workspaceAccountSettings = {
  authUpdateProfile: (input) => profile('/auth/me', 'PATCH', input),
  authUploadAvatar: (image) =>
    profile(
      '/auth/me/avatar',
      'PUT',
      new Blob([new Uint8Array(image)], { type: 'application/octet-stream' }),
    ),
  authRemoveAvatar: () => profile('/auth/me/avatar', 'DELETE'),
  atlasListSignInSessions: async () =>
    (await request<{ sessions: SignInSession[] }>('/auth/sessions')).sessions,
  atlasSignOutSession: async (id) => {
    await request(`/auth/sessions/${encodeURIComponent(id)}`, 'DELETE')
  },
  atlasSignOutOtherSessions: async () =>
    (await request<{ revoked: number }>('/auth/sessions', 'DELETE')).revoked,
  atlasCreatePairing: () => request<Pairing>('/auth/pairings', 'POST'),
  atlasPairingStatus: (id) => request<PairingStatus>(`/auth/pairings/${encodeURIComponent(id)}`),
} satisfies Pick<
  Window['api'],
  | 'authUpdateProfile'
  | 'authUploadAvatar'
  | 'authRemoveAvatar'
  | 'atlasListSignInSessions'
  | 'atlasSignOutSession'
  | 'atlasSignOutOtherSessions'
  | 'atlasCreatePairing'
  | 'atlasPairingStatus'
>
