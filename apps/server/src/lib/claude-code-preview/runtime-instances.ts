import type { LocalRuntimeSummary } from './local-runtime-catalog'
import type { OpenAbProvider } from './runtime-provider'
import type { RuntimeTargetRef } from '@/lib/agent/devices/local-runtime/address'
import type { UserSandboxStatus } from '@/lib/agent/sandboxes'

export type RuntimeInstance = {
  /** Registered but not reachable from here yet, so nothing can move onto it. */
  notReady?: true
  id: string
  /** Stable opaque UUID identifying this runtime independently of legacy composite IDs. */
  runtimeId?: string
  /** Stable opaque UUID for the underlying computer when bound to a computer/VPS host. */
  computerId?: string
  /** Opaque UUID of the backing ProviderConnection when routed via Provider Registry. */
  providerConnectionId?: string
  /** Structured target metadata so clients never parse composite string IDs. */
  ref?: RuntimeTargetRef
  provider: OpenAbProvider
  label: string
  status: 'active' | 'disabled'
  kind: 'external' | 'development' | 'local'
  /** Self-hosted only: whether this team holds its own pairing or the runtime's shared password. */
  connection?: 'paired' | 'password'
  /** Set for `local`: one of the requesting user's own computers. */
  local?: LocalRuntimeSummary
  /** Set for `vps_user_sandbox`: strictly private to `ownerUserId`. */
  sandbox?: {
    sandboxId: string
    status: UserSandboxStatus
    ownerUserId: string
    containerName: string
    lastActiveAt?: string
  }
  deletion?: { state: 'deleting'; error?: string }
  createdAt: string
}
