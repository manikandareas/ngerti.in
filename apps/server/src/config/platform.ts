import {
  DEFAULT_AGENT_DRAIN_DEADLINE_MS,
  DEFAULT_LB_GRACE_MS,
  DEFAULT_TERMINATION_GRACE_SECONDS,
  resolveShutdownBudget,
} from '@/lib/shutdown-budget'

import { cloudConfig } from './cloud'
import { bool, boundedFloat, boundedInt, optional, optionalList } from './env'

function relayTokenSecret(): string | undefined {
  const secret = optional('NGERTIIN_RELAY_TOKEN_SECRET')?.trim()

  if (!secret) return undefined
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('NGERTIIN_RELAY_TOKEN_SECRET must be at least 32 bytes')
  }

  return secret
}

function downloadHandoffRateLimitSecret(): string | undefined {
  const secret = optional('DOWNLOAD_HANDOFF_RATE_LIMIT_SECRET')?.trim()

  if (!secret) return undefined
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('DOWNLOAD_HANDOFF_RATE_LIMIT_SECRET must be at least 32 bytes')
  }

  return secret
}

function desktopDownloadUrl(): string | undefined {
  const value = optional('NGERTIIN_DESKTOP_DOWNLOAD_URL')

  if (!value) return undefined
  const url = new URL(value)

  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('NGERTIIN_DESKTOP_DOWNLOAD_URL must be an HTTP(S) release URL without credentials')

  return url.toString()
}

export type InstanceMode = 'single_org' | 'multi_tenant'

/** Only provisioning, onboarding and policy code may branch on this. */
function instanceMode(): InstanceMode {
  const value = optional('NGERTIIN_INSTANCE_MODE')?.trim() ?? 'multi_tenant'

  if (value !== 'single_org' && value !== 'multi_tenant')
    throw new Error('NGERTIIN_INSTANCE_MODE must be single_org or multi_tenant')

  return value
}

// How this replica reaches the rest of the cluster: the on-prem relay, the
// SIGTERM drain budget, and the shared redis.
export function platformConfig() {
  const mode = instanceMode()

  return {
    cloud: cloudConfig(mode),
    cloudAdmin: {
      origin: optional('NGERTIIN_CLOUD_ADMIN_ORIGIN'),
      setupEmail: optional('NGERTIIN_CLOUD_SETUP_EMAIL'),
      ownerId: optional('NGERTIIN_CLOUD_OWNER_ID'),
      alertEmail: optional('NGERTIIN_CLOUD_OWNER_ALERT_EMAIL')?.trim().toLowerCase(),
      mfaKey: optional('NGERTIIN_CLOUD_OWNER_MFA_KEY'),
      port: optional('NGERTIIN_CLOUD_ADMIN_PORT'),
    },
    downloadHandoff: {
      // Shared only with the localhost server. It authenticates the landing
      // page's requests to the cross-replica email-handoff rate limiter.
      rateLimitSecret: downloadHandoffRateLimitSecret(),
    },
    // On-prem Kubernetes clusters reached through apps/kube-relay. All three are
    // needed for the feature to work; with any of them unset it stays dormant and
    // no on-prem cluster can be enrolled.
    relay: {
      // Shared HMAC secret for relay tokens — the SAME value the relay runs with
      // (NGERTIIN_RELAY_TOKEN_SECRET there). Rotating it invalidates every enrolled
      // cluster's agent token at once. The relay refuses to start below 32 bytes,
      // so accepting a shorter one here would only move the failure to the far
      // side of a token nobody can verify.
      tokenSecret: relayTokenSecret(),
      // host:port customers' agent pods dial. Shown in the install manifest.
      agentEndpoint: optional('NGERTIIN_RELAY_AGENT_ENDPOINT')?.trim() || undefined,
      // host:port of the relay's CONNECT proxy, used as a kubeconfig proxy-url.
      // No path: client-go rejects one.
      proxyEndpoint: optional('NGERTIIN_RELAY_PROXY_ENDPOINT')?.trim() || undefined,
      // Authenticated status base URL. Production uses the proxy's public TLS
      // listener so backend replicas in either cluster query the same relay;
      // unset degrades "has the customer's pod connected" to unknown.
      statusUrl: optional('NGERTIIN_RELAY_STATUS_URL')?.trim().replace(/\/$/, '') || undefined,
      // The agent image handed to customers. No default on purpose: the fallback
      // would be a mutable tag, and every manifest generated from it could quietly
      // start resolving to different agent code inside someone's cluster. An
      // unset value leaves the feature dormant like the rest of this section.
      agentImage: optional('NGERTIIN_RELAY_AGENT_IMAGE')?.trim() || undefined,
    },
    shutdown: resolveShutdownBudget({
      // The pod's actual terminationGracePeriodSeconds, injected by the
      // Deployment manifest rather than by any checked-in env file, so it is
      // allowlisted in config.env-sync.test.ts rather than .env.example.
      terminationGraceMs:
        boundedInt('TERMINATION_GRACE_SECONDS', DEFAULT_TERMINATION_GRACE_SECONDS, {
          min: 1,
          max: 3_600,
        }) * 1_000,
      // Grace for k8s to deregister this pod (readiness → 503) before we stop accepting.
      lbGraceMs: boundedInt('AGENT_SHUTDOWN_LB_GRACE_MS', DEFAULT_LB_GRACE_MS, {
        min: 0,
        max: 60_000,
      }),
      // Requested wait for in-flight agent runs on SIGTERM; clamped down to
      // whatever the grace period can afford.
      agentDrainDeadlineMs: boundedInt(
        'AGENT_SHUTDOWN_DRAIN_DEADLINE_MS',
        DEFAULT_AGENT_DRAIN_DEADLINE_MS,
        { min: 0, max: 30 * 60 * 1_000 },
      ),
    }),
    redis: {
      enabled: optional('ATLAS_REDIS_ENABLED') === 'true',
      host: optional('ATLAS_REDIS_HOST'),
      port: boundedInt('ATLAS_REDIS_PORT', 6379, { min: 1, max: 65535 }),
      sentinels: optionalList('ATLAS_REDIS_SENTINELS'),
      masterName: process.env.ATLAS_REDIS_MASTER ?? 'mymaster',
      password: optional('REDIS_PASSWORD'),
      db: 0,
      opTimeoutMs: 500,
      // Off-cluster escape hatch: remap the in-cluster master DNS Sentinel
      // returns to a locally reachable host. Format: "host:port=host:port,..."
      // Empty in normal in-cluster runs.
      natMap: optionalList('ATLAS_REDIS_NAT_MAP'),
    },
    releases: {
      feedUrl: optional('NGERTIIN_RELEASE_FEED_URL'),
      repository: optional('NGERTIIN_RUNTIME_REPOSITORY') ?? 'ngertiin-runtime',
      cliVersion: optional('NGERTIIN_CLI_VERSION'),
      cliDirectory: optional('NGERTIIN_CLI_RELEASE_DIR'),
      desktopDownloadUrl: desktopDownloadUrl(),
    },
    telemetry: {
      // Opt-in health reports to Ngertiin (lib/telemetry), issued per instance and
      // revocable. Unset = nothing is collected or sent.
      key: optional('NGERTIIN_TELEMETRY_URL') ? optional('NGERTIIN_TELEMETRY_KEY') : undefined,
      url: optional('NGERTIIN_TELEMETRY_URL') ?? '',
    },
    orgRuntime: {
      // Optional internal URL for the always-on Org VPS Runtime (`--profile org-runtime`).
      // When set, `/health/ready` probes it and reports `{ orgRuntime: { status } }`.
      url: optional('NGERTIIN_ORG_RUNTIME_URL')?.trim().replace(/\/$/u, '') || undefined,
      // When true, an unreachable Org VPS Runtime flips `/health/ready` to 503.
      required: bool('NGERTIIN_ORG_RUNTIME_REQUIRED', false),
      // ACP transport key of the org runtime. In `single_org` the backend binds the
      // runtime to the org with it on start; unset leaves the binding to an admin.
      authKey: optional('NGERTIIN_ORG_RUNTIME_AUTH_KEY')?.trim() || undefined,
    },
    instance: {
      mode,
      // `single_org` with several existing orgs: the one that receives auto-bound
      // runtimes and the sign-up policy. Unset picks the oldest live org.
      primaryTeamId: optional('NGERTIIN_PRIMARY_TEAM_ID')?.trim() || undefined,
    },
    // The Docker host members' cloud computers run on. The env names predate cloud
    // computers, when the same proxy and limits served per-user sandboxes.
    userSandbox: {
      // Scoped Docker Engine API proxy URL (e.g. `http://docker-socket-proxy:2375`).
      // Never exposed to runtime containers.
      dockerProxyUrl:
        optional('NGERTIIN_DOCKER_PROXY_URL')?.trim().replace(/\/$/u, '') || undefined,
      cpus: boundedFloat('NGERTIIN_USER_SANDBOX_CPUS', 1.5, { min: 0.25, max: 32 }),
      memoryMb: boundedInt('NGERTIIN_USER_SANDBOX_MEMORY_MB', 2048, { min: 256, max: 65536 }),
      pidsLimit: boundedInt('NGERTIIN_USER_SANDBOX_PIDS_LIMIT', 256, { min: 32, max: 4096 }),
      // How long a retired per-user sandbox's volume (which may hold a sign-in) is kept.
      offboardRetentionDays: boundedInt('NGERTIIN_USER_SANDBOX_OFFBOARD_RETENTION_DAYS', 7, {
        min: 0,
        max: 365,
      }),
    },
    cloudComputer: {
      // Image of a member's cloud computer: the runtime image with every agent CLI. Set
      // together with NGERTIIN_DOCKER_PROXY_URL, it makes Boxes containers on this host.
      // Its CPU, memory and PID limits are the user sandbox's.
      image: optional('NGERTIIN_CLOUD_COMPUTER_IMAGE')?.trim() || undefined,
      // Bridge network the containers join; created when missing.
      network: optional('NGERTIIN_CLOUD_COMPUTER_NETWORK')?.trim() || 'ngertiin-cloud-computers',
      // Where a cloud computer dials Ngertiin; unset is the public URL, whose host (and the
      // files host) resolve to this Docker host inside the container, avoiding the hairpin.
      apiUrl: optional('NGERTIIN_CLOUD_COMPUTER_API_URL')?.trim().replace(/\/$/u, '') || undefined,
      maxRunning: boundedInt('NGERTIIN_CLOUD_COMPUTER_MAX_RUNNING', 8, { min: 1, max: 1000 }),
    },
  }
}
