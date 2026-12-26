/**
 * Emit one scope row per registered HTTP operation and per non-HTTP boundary.
 * A row specifies the required authority, not a claim of end-to-end coverage.
 * Run with bun deploy/cloud/inventory.ts. The router test checks the input manifest.
 */
import routes from '../../apps/server/src/routes/route-access.json'

const policies = {
  login: [
    'prospective identity or invited user',
    'verified invitation when enrolling',
    'challenge, expiry, session and current enrollment policy',
  ],
  system: ['deployment', 'none', 'configured service identity or public metadata'],
  answer: [
    'registered device and active user session',
    'team and conversation bound to the decision',
    'single-use answer grant, expiry, current membership and actionable request',
  ],
  user: ['authenticated account', 'none', 'live session, account status and verification'],
  directory: [
    'actor or inviter',
    'stored membership / invitation',
    'account, current role and invitation state',
  ],
  team: ['current member', 'route and stored team', 'membership incarnation and live role'],
  conversation: [
    'stored owner and acting user',
    'conversation.teamId',
    'current membership, audience, parent and runtime binding',
  ],
  private: [
    'stored owner only',
    'persisted resource team',
    'membership incarnation, owner and resource revision',
  ],
  connection: [
    'credential owner and delegated actor',
    'connection and conversation team',
    'selection, consent, active connection and current grants',
  ],
  computer: [
    'device owner and granted actor',
    'box.teamId or active local grant',
    'device grant, current membership, generation and run lease',
  ],
  project: [
    'project owner and acting member',
    'persisted checkout team',
    'project ACL, checkout, binding and operation revision',
  ],
  schedule: [
    'saved owner and actor',
    'trigger and destination team',
    'current grants, occurrence, placement and configuration revision',
  ],
  files: [
    'producer or authorized conversation viewer',
    'stored group and scoped key',
    'membership incarnation, posted attachment, grant revision and expiry',
  ],
  cloud: [
    'named beneficiary or current billing contact',
    'payer team',
    'membership incarnation, account revision, period, grant and generation',
  ],
  bridge: [
    'linked actor and issuing service',
    'verified installation or trigger',
    'delivery identity, source event and current destination grant',
  ],
  blocked: ['none', 'none', 'disabled on Cloud before any external action'],
} as const
type Policy = keyof typeof policies

const classifiers: [RegExp, Policy][] = [
  [
    /^\/(?:admin|_dev)(?:\/|$)|^\/teams\/(?:migration|:teamId\/(?:box-billing|migration|voice-transcriptions))(?:\/|$)/,
    'blocked',
  ],
  [/^\/teams\/:teamId\/cloud\//, 'cloud'],
  [/^\/mobile\/config$/, 'system'],
  [/^\/push\/answers$/, 'answer'],
  [/^\/desktop\/download-email$/, 'user'],
  [/^\/auth\/devices\/join$/, 'computer'],
  [/^\/teams\/:teamId\/favorites$/, 'private'],
  [/^\/_workspace\/streams\/teams\/:teamId\/(?:runtime-desktop|agent-browser)\//, 'computer'],
  [/^\/_workspace\/streams\/teams\/:teamId\/project-(?:browser|terminal)\//, 'project'],
  [/\/(?:cloud-download|file-transfers|attachments)(?:\/|$)/, 'files'],
  [/\/(?:agent-triggers|triggers|proactive|goals)(?:\/|$)/, 'schedule'],
  [/\/(?:project-workspace|project-browser|project-terminal|projects)(?:\/|$)/, 'project'],
  [
    /\/(?:computers|devices|agent-runtimes|codex-runtimes|claude-code-runtimes|runtime-desktop|agent-browser|runtime-fallbacks|browser-tabs)(?:\/|$)/,
    'computer',
  ],
  [
    /^\/(?:personal-credentials|internal\/(?:llm-proxy|claude-code-runtime-skills))|^\/teams\/:teamId\/(?:providers|composio|connectors|instabox-accounts|google-oauth-client|credential-access|website-credentials|personal-credentials)/,
    'connection',
  ],
  [/^\/(?:webhooks|mcp|oauth)(?:\/|$)/, 'bridge'],
  [/^\/(?:agent-journal|agent\/(?:memories|bot-imports|credential-options))(\x2f|$)/, 'private'],
  [
    /^\/(?:agent-sessions|agent\/(?:auto-mode|boards|bots|channels|chat|conversations|plans|unread-count))(\x2f|$)/,
    'conversation',
  ],
  [
    /^\/teams\/:teamId\/(?:agent-changes|agent-runtime|allowed-email-domains|avatar|billing|binding-share-default|box-usage|favorites|instructions|invitations|knowledge|leave|members|personal-computers|skills|transfer-ownership|usage)(?:\/|$)/,
    'team',
  ],
  [/^\/(?:teams(?:\/:teamId)?$|teams\/discoverable|invitations|invite)/, 'directory'],
  [/^\/(?:auth|feedback|push|waitlist)(?:\/|$)/, 'user'],
  [
    /^\/(?:\.well-known|avatars|health|internal\/(?:\.well-known|download-handoff-rate-limit)|openapi\.json|cli|desktop)(?:\/|$)/,
    'system',
  ],
]

const resources: Record<Policy, string[]> = {
  login: [
    'email, social, MFA and device challenges, native session redemption and expiration',
    'Cloud signup invitation lookup and verified identity creation',
  ],
  system: [
    'index.ts: health, telemetry, retention and process probes',
    'lib/journal/seal-scheduler: sealing and archival',
    'Redis replica presence and coordination',
    'health telemetry, runtime metrics and event-loop probes',
    'CLI update manifests and release asset download',
  ],
  answer: ['Redis push answer grants, device registration and decision expiry'],
  user: [
    'user_sessions, CLI personal token and password epoch',
    'identity cache: display only, never Cloud authority',
    'CLI login, logout, auth list, auth status, auth switch, token list, token revoke and agent-profile',
    'native auth, account deletion and client push destinations',
  ],
  directory: [
    'teams.members, invitation and domain enrollment',
    'CLI team, selected team and local account alias',
    'ownership transfer: contact and beneficiary stay unchanged',
  ],
  team: [
    'team skills, instructions and tenant overlay cache',
    'agent_workspace_boards and scope-aware change stream visibility',
    'workspace board watcher, cards and change-stream resume',
    'knowledge search, team skill objects, manifest, overlay and history',
  ],
  conversation: [
    'agent_conversations, messages, events, journal reads and replay',
    'pending-queue Redis head, code-queue and channel posts',
    'thread-queue delivery, inherited child task and session release',
    'conversation-watch SSE and board invalidation',
    'agent CLI token, MCP session, owner and actor context',
    'CLI conversations, resume, exec, code, bots, stop, TUI and local transcript cache',
    'turn-delivery, active turn and native handoff, stall sweeper, watchdog and recovery',
    'automatic conversation archival, change stream replay, scope-filtered list and search',
    'project child task parent resolution and inherited session releases',
  ],
  private: [
    'memory slots, retention rollup and private artifacts',
    'bot import staging, cleanup and scheduled archival',
    'favorite lists, activity and personal exports',
    'personal journal segments, signed manifest, compliance and history exports',
    'conversation summary cache, retained memory and private task artifacts',
  ],
  connection: [
    'OAuth, Composio, personal keys and inherited credential source',
    'website-credentials approval, delivery and recovery',
    'per-turn proxy, sign-in, model selection and moves',
    'CLI model, provider catalog cache, provider selection and credential revision',
    'website credential recovery, tool approvals and saved grants',
  ],
  computer: [
    'device grants, connected terminals, browser, runtime tunnel, desktop and reconnect',
    'queued-wake, offline delivery, handoff and provider repair',
    'personal computer: no inherited managed billing',
    'CLI agent join, runtime, login, device credential, holder lease and local provider metadata',
    'workspace socket session, runtime metrics, status cache and takeover',
  ],
  project: [
    'checkout leases, files, terminal, project history and GitHub watcher',
    'project operation queue and retention cleanup',
    'project browser and terminal relay, checkout revision and reconnect',
    'GitHub watch, project-trigger occurrence and work-link adoption',
  ],
  schedule: [
    'BullMQ trigger queue and worker: cron, once, webhook, missed runs',
    'routine heartbeat, goal, board, proactive delivery and email schedules',
    'scheduler, trigger executor, placement and private wake',
    'CLI triggers and triggers usage, trigger revision and occurrence',
    'workspace Goals and Routine heartbeats, proactive deliveries and mail sweeps',
  ],
  files: [
    'transfers/{team}/{group}/{item}, download ticket, stream, range and ZIP',
    'project attachment and runtime mirror',
    'external customer S3 and R2 URLs: provider expiry, ineligible for managed storage',
    'channel file, MCP file, Slack and Discord delivery and signed URL redemption',
    'upload intent, transfer admission, object prefix, finalization and expiry',
  ],
  cloud: [
    'account, seat, grant buckets and append-only postings',
    'allocation, intervals, private binding, hold, active lease and generation',
    'transactional outbox, consumer receipt, reconciliation and startup fences',
    'manual grant and correction audit, billing contact epoch, nomination and renewal',
    'daily rebuild, 30 second recovery, unknown charges, global capacity and cleanup',
  ],
  bridge: [
    'GitHub, resource, channel and webhook delivery',
    'external integration token, source event and deduplication',
  ],
  blocked: [
    'legacy admin cache and directory, support and FinOps routes',
    'legacy free sweeps, Box checkout, team migration, voice and shared host',
    'payment processor, live platform provider and operator routes pending qualification',
    'ngertiin-admin bootstrap, sign-in-code, join-token and telemetry',
  ],
}

function row(resource: string, gate: string, policy: Policy) {
  const [owner, team, revision] = policies[policy]
  return { resource, gate, policy, owner, team, revision }
}

const http = Object.entries(routes).map(([operation, gate]) => {
  const path = operation.slice(operation.indexOf(' ') + 1)
  if (gate === 'public' && path.startsWith('/auth/') && path !== '/auth/devices/join')
    return row(operation, gate, 'login')
  const match = classifiers.find(([pattern]) => pattern.test(path))
  if (!match) throw new Error('Missing scope for ' + operation)
  return row(operation, gate, match[1])
})
const internal = (Object.keys(resources) as Policy[]).flatMap((policy) =>
  resources[policy].map((name) => row(name, 'internal', policy)),
)
console.log(JSON.stringify({ http, internal }, null, 2))
