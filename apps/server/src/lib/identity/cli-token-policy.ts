import type { CliTokenKind } from './cli-tokens'

/**
 * Both kinds, and agent runs too: minting credentials takes a real sign-in, so
 * a leaked CLI token or a run's short-lived JWT cannot outlive its own
 * revocation or expiry. That covers tokens, device-code approval
 * and device join tokens (redeemed into an independent device credential).
 */
const SESSION_ONLY: [RegExp, RegExp][] = [
  [/./, /^\/teams\/[^/]+\/(?:website-credentials|credential-access)(?:\/|$)/],
  [/^(POST|PATCH|PUT|DELETE)$/, /^\/teams\/[^/]+\/cloud(?:\/|$)/],
  [/^POST$/, /^\/auth\/cli-tokens\/?$/],
  [/./, /^\/auth\/sessions(\/|$)/],
  [/./, /^\/auth\/mfa(\/|$)/],
  [/./, /^\/auth\/device\/approve\/?$/],
  [/^POST$/, /^\/agent\/devices\/join-tokens\/?$/],
  // Agents post with channel_post, which spends the agents' budget; a token posting
  // here would refill it for them.
  [/^POST$/, /^\/agent\/conversations\/[^/]+\/channel-messages\/?$/],
]

/**
 * Bots (agent tokens) and tasks (agent runs) act as their user, but never on
 * the user's account, their tokens, their computers, the team's agents, team
 * membership or billing. Other teams are refused by `token-team-scope`, not here.
 */
const AGENT_DENIED: [RegExp, RegExp][] = [
  [/^POST$/, /^\/agent\/bots\/?$/],
  [
    /^(PATCH|PUT|DELETE)$/,
    /^\/agent\/conversations\/[^/]+\/(?:chief-of-staff|lead|avatar(?:\/image)?|title|archive|credentials|model-config|parent)\/?$/,
  ],
  [/^(POST|PATCH|PUT|DELETE)$/, /^\/agent\/triggers(?:\/|$)/],
  [/^(POST|PATCH|PUT|DELETE)$/, /^\/teams\/[^/]+\/agent-triggers(?:\/|$)/],
  [/./, /^\/auth\/cli-tokens(\/|$)/],
  [/./, /^\/auth\/account-deletion/],
  [/^(PUT|PATCH|DELETE)$/, /^\/auth\/(me|ai-consent)(\/|$)/],
  [/./, /^\/push\//],
  [/./, /^\/agent\/devices(\/|$)/],
  // Restarting a computer's Ngertiin Desktop ends every agent on it: its person only.
  [/./, /^\/teams\/[^/]+\/computers(\/|$)/],
  [/./, /^\/invitations(\/|$)/],
  [/./, /^\/personal-credentials(\/|$)/],
  [/^POST$/, /^\/teams\/?$/],
  [/^POST$/, /^\/teams\/discoverable\//],
  [/^(PUT|PATCH|DELETE)$/, /^\/teams\/[^/]+\/?$/],
  [
    /^(PUT|PATCH|DELETE)$/,
    /^\/teams\/[^/]+\/(agent-runtime|allowed-email-domains|personal-computers)\/?$/,
  ],
  // Every write to the team's agents and the user's agent fallback, except a
  // runtime's files, login and sign-in requests. A new write route is denied
  // until it is listed in the exception.
  [
    /^(POST|PUT|PATCH|DELETE)$/,
    /^\/teams\/[^/]+\/(runtime-fallback|(agent|claude-code|codex)-runtimes(?!\/[^/]+\/(files|login|sign-in-requests)(\/|$)))(\/|$)/,
  ],
  [/^(POST|PUT|PATCH|DELETE)$/, /^\/teams\/[^/]+\/(members|invitations)(\/|$)/],
  [/./, /^\/teams\/[^/]+\/(leave|billing|cloud|transfer-ownership)(\/|$)/],
]

/** Why this CLI token or agent run may not make this request, or null when it may. */
export function cliTokenDenied(
  cliToken: { kind: CliTokenKind | 'run' },
  method: string,
  path: string,
): string | null {
  const hit = (rules: [RegExp, RegExp][]) => rules.some(([m, p]) => m.test(method) && p.test(path))

  if (hit(SESSION_ONLY)) return 'Sign in on localhost to do this; a CLI token or agent run cannot.'
  if (cliToken.kind !== 'personal' && hit(AGENT_DENIED)) {
    return 'A bot or task cannot manage the account, its tokens, computers, agents, team membership or billing.'
  }

  return null
}
