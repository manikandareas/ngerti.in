import type { RuntimeInstance } from '../claude-code-preview/runtime-instances'
import type { ProviderConnection } from '../agent/providers/types'

export const team: RuntimeInstance = {
  provider: 'pi',
  label: 'Team',
  id: 'org-pi',
  kind: 'external',
  status: 'active',
  createdAt: '',
}
export const personal: RuntimeInstance = {
  ...team,
  id: 'local-pi',
  kind: 'local',
  local: {
    online: true,
    ownerUserId: 'user',
    deviceId: 'host',
    deviceLabel: 'My computer',
    privateComputer: true,
    signedIn: false,
  },
}
export const claude: RuntimeInstance = {
  ...personal,
  id: 'claude',
  provider: 'claude-code',
  local: { ...personal.local!, signedIn: true },
}
export const key = {
  canUse: true,
  connection: {
    connectionId: 'key',
    label: 'Work',
    scope: 'org',
    status: 'ready',
    billingMode: 'api_key',
    provider: 'openai-api',
    encryptedSecret: { ciphertext: 'not-for-the-client' },
    updatedAt: new Date(0),
  } as unknown as ProviderConnection,
}
export const custom = {
  ...key,
  connection: { ...key.connection, provider: 'custom-openai' as const },
}
export const matrix: [RuntimeInstance[], (typeof key)[], string[], string[]][] = [
  [[team], [], [], []],
  [[team], [key], ['org-pi#key:key'], []],
  [[team, claude], [key], ['org-pi#key:key', 'claude'], ['claude']],
  [[team, personal], [key], ['org-pi#key:key', 'local-pi#key:key'], ['local-pi#key:key']],
  [[team], [custom], [], []],
  [[team, claude], [], ['claude'], ['claude']],
]
