export const prefix = '/_workspace'
export const signInRoutes = new Set(['/auth/email/verify-code', '/auth/mfa/verify'])
export const publicRoutes = new Set([
  'POST /auth/email/request-code',
  'POST /auth/mfa/verify/options',
])
// Only the authenticated native workspace uses these. Sign-in verification stays public.
export function desktopSecurityRoute(method: string, path: string) {
  return (
    (method === 'GET' && path === '/auth/mfa') ||
    (method === 'POST' &&
      /^\/auth\/mfa\/(?:totp\/(?:setup|confirm)|recovery-codes|disable|reauth|passkeys(?:\/options)?)$/.test(
        path,
      )) ||
    (method === 'DELETE' && /^\/auth\/mfa\/passkeys\/[A-Za-z0-9_-]{1,1364}$/.test(path))
  )
}

const team = '/teams/[a-f0-9]{24}'
const id = '[A-Za-z0-9_-]{1,200}'
const conversation = `/agent/conversations/${id}`
const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
const chatPermission = new RegExp(
  `^${conversation}/agents/${id}/permissions/(?:ngertiin-)?${uuid}$`,
)
const project = `/agent/projects/${id}`
const trigger = '/agent/triggers/[a-f0-9]{24}'
const watches = `${trigger}/proactive/watches`

export const briefing = new RegExp(`^/agent/proactive/messages/${id}/briefing-[a-f0-9-]{36}$`)
const runtimes = `${team}/agent-runtimes`
const runtimeId = '[A-Za-z0-9_-]{1,320}'
const runtime = `${runtimes}/${runtimeId}`
const device = '/agent/devices/[A-Za-z0-9_-]{1,128}'
const providers = `${team}/providers`
const providerConnection = `${providers}/[A-Za-z0-9_-]{1,128}`
const computer = `${team}/computers/[A-Za-z0-9_-]{1,128}`
const instabox = `${team}/instabox-accounts`
const instructions = `${team}/instructions`
const skills = `${team}/skills`
const memories = '/agent/memories'
const fileTransfers = `${team}/file-transfers`
const fileGroup = '[a-f0-9]{24}'

export const downloadGroup = new RegExp(
  `^(?:(?:/agent-sessions/${id})?${fileTransfers}/${fileGroup}/download|${conversation}/attachments/${fileGroup})$`,
)
export const fileBytesPrefix = '/file-bytes'
export const teamZipExport = new RegExp(`^${team}/migration/export$`)
export const auditExport = '/agent-journal/export'
export const routes: Record<string, RegExp[]> = {
  GET: [
    new RegExp(`^${team}/browser-tabs/${id}/preview$`),
    new RegExp(
      `^${team}/(?:credential-access|website-credentials(?:/(?:${id}/activity|activity(?:/export)?))?)$`,
    ),
    /^\/agent\/auto-mode\/bypass$/,
    /^\/agent\/proactive$/,
    chatPermission,
    new RegExp(`^${conversation}/agents/${id}/permissions/live-control$`),
    briefing,
    new RegExp(`^${providers}(?:/[A-Za-z0-9_-]{1,128}(?:/audit)?)?$`),
    new RegExp(
      `^/agent/projects(?:/${id}(?:/(?:checkouts|config|repositories|files|attempts|bots))?|/operations/${id})?$`,
    ),
    new RegExp(
      `^${conversation}/project-workspace/(?:links|history|terminals|git|diff|runs|files|file|attachment|search|index|operation|preparation|restores|repositories|pulls|retention|retention-preview)$`,
    ),
    /^\/agent\/plans\/\d+$/,
    new RegExp(`^${team}/composio-connectors(?:/catalog)?$`),
    /^\/agent\/bot-imports\/(?:export-skill|[a-f0-9]{64})$/,
    /^\/auth\/me\/code$/,
    /^\/(?:auth\/me|teams(?:\/discoverable)?|invitations)$/,
    /^\/auth\/(?:sessions|pairings\/[a-f0-9-]{36})$/,
    new RegExp(
      `^${team}/(?:members|invitations|favorites|agent-runtimes|agent-changes|runtime-fallbacks|usage/query)$`,
    ),
    /^\/agent\/(?:conversations|channels\/mentions|credential-options|devices|goals|triggers)$/,
    /^\/agent\/boards(?:\/activity|\/[a-f0-9-]{36}(?:\/cards\/[a-f0-9-]{36}(?:\/comments)?)?)?$/,
    new RegExp(`^/agent-journal(?:/${id})?$`),
    new RegExp(
      `^${conversation}(?:/(?:agents|participants|messages|model-config|goals|queue|work|resources|runtime-move|file-source|attachments/${id}))?$`,
    ),
    new RegExp(`^${runtime}/(?:model-config|status|metrics|login)$`),
    new RegExp(`^${runtime}/files(?:/content)?$`),
    new RegExp(`^${runtimes}/quota(?:/history)?$`),
    new RegExp(`^${device}/(?:share|access-audit|runtime-activity|audit)$`),
    /^\/agent\/devices\/share-approvals\/mine$/,
    new RegExp(`^${team}/box-usage(?:/history)?$`),
    new RegExp(`^${team}/box-billing/subscription$`),
    new RegExp(
      `^${team}/cloud/(?:billing|summary|usage|activity|access-requests|operations/[0-9a-f-]{36}|exports/[0-9a-f-]{36}/download)$`,
    ),
    new RegExp(`^${instabox}(?:/[a-f0-9]{24})?$`),
    new RegExp(`^${instructions}$`),
    new RegExp(`^${skills}/(?:manifest|objects|object|history)$`),
    new RegExp(`^${memories}(?:/(?:${id}|(?:attribution|ingest)/${id}))?$`),
    new RegExp(`^${team}/connectors$`),
    /^\/agent\/triggers\/scheduler-status$/,
    new RegExp(`^${trigger}/usage$`),
    new RegExp(`^${trigger}$`),
    new RegExp(`^${watches}$`),
    new RegExp(`^${fileTransfers}/[a-f0-9]{24}/download$`),
    new RegExp(`^/agent-sessions/${id}${fileTransfers}/(?:downloads|[a-f0-9]{24}/download)$`),
  ],
  POST: [
    new RegExp(`^${team}/website-credentials/(?:sync|stage|commit|${id}/(?:disable|enable))$`),
    new RegExp(
      `^${team}/credential-access/${id}/(?:approve|deny|manual|cancel|claim|check|receipt)$`,
    ),
    /^\/agent\/proactive\/introduction$/,
    /^\/auth\/pairings$/,
    chatPermission,
    briefing,
    new RegExp(`^${providers}(?:/check-models)?$`),
    new RegExp(
      `^${conversation}/project-workspace/pulls/(?:lookup|inspect|link|create|reconcile|settle)$`,
    ),
    new RegExp(`^${project}/attempts(?:/base|/${id}/(?:start|preview|apply)/${id})?$`),
    new RegExp(`^/agent/projects/operations/${id}/(?:reconcile|cancel)$`),
    new RegExp(
      `^${conversation}/project-workspace/(?:links/(?:browse|link|configure|inspect|publish)|status|tools|editor|history-preview|history-apply|git|file|attachment|retry-preparation|cancel-preparation|action|promote|restore-preview|restore|fork|retention)$`,
    ),
    /^\/agent\/projects(?:\/(?:provision|send))?$/,
    new RegExp(`^${project}/(?:repair|unregister|config)$`),
    new RegExp(`^${team}/composio-connectors(?:/custom|/[a-f0-9]{24}/refresh)?$`),
    new RegExp(`^${team}/voice-transcriptions$`),
    new RegExp(`^${runtime}/models/refresh$`),
    /^\/agent\/bot-imports\/(?:preview|[a-f0-9]{64}\/apply)$/,
    new RegExp(`^${team}/knowledge/(?:search|contributions|issues)$`),
    /^\/(?:teams|teams\/discoverable\/[a-f0-9]{24}\/join|invitations\/[a-f0-9]{24}\/(?:accept|reject))$/,
    new RegExp(`^${team}/(?:invitations(?:/[a-f0-9]{24}/resend)?|leave)$`),
    teamZipExport,
    /^\/teams\/migration\/(?:preview|import)$/,
    /^\/agent\/(?:channels|bots|chat|devices\/(?:join-tokens|boxes)|triggers)$/,
    /^\/agent\/boards(?:\/[a-f0-9-]{36}\/columns(?:\/reorder)?)?$/,
    /^\/agent\/boards\/[a-f0-9-]{36}\/cards(?:\/[a-f0-9-]{36}\/(?:move|start|stop|resume|comments))?$/,
    new RegExp(`^${device}/(?:agents|box/(?:pause|resume))$`),
    new RegExp(`^${computer}/(?:app-update|clear-caches)$`),
    new RegExp(`^${team}/runtime-desktop/(?:${id}|runtime/${runtimeId})$`),
    new RegExp(`^${team}/box-billing/page$`),
    new RegExp(
      `^${team}/cloud/(?:billing/(?:checkout|portal|refresh)|ai-consent|starts|exports|deletions|computers/[0-9a-f-]{36}/pause|operations/[0-9a-f-]{36}/(?:cancel|notify))$`,
    ),
    new RegExp(`^${team}/cloud/access-requests(?:/[0-9a-f-]{36}/decision)?$`),
    new RegExp(`^${instabox}$`),
    new RegExp(`^${trigger}/(?:test-fire|proactive/not-urgent)$`),
    new RegExp(`^${watches}/[a-f0-9]{24}/confirm$`),
    new RegExp(`^/agent/chat/${id}/(?:abort|report-failure)$`),
    new RegExp(
      `^${conversation}/(?:agents(?:/${id}/wake)?|participants|channel-messages|channel-prepare|bot-onboarding|bot|read|runtime|forks|edit-forks|cancel-runtime|steer)$`,
    ),
    new RegExp(`^${conversation}/(?:queue/control|work/[a-f0-9]{64}/(?:review|stop))$`),
    // Only live, single-use desktop approvals pass through the workspace.
    new RegExp(`^${conversation}/permissions/ngertiin-${uuid}$`),
    new RegExp(`^${conversation}/decisions/${id}/(?:answer|snooze|resolve)$`),
    new RegExp(`^${conversation}/messages/${id}/(?:retract|feedback)$`),
    new RegExp(`^${runtimes}/(?:probe-provider|external|pair)$`),
    new RegExp(`^${runtime}/(?:login(?:/code)?|sign-in-requests|update)$`),
    new RegExp(`^${runtime}/files/transfer$`),
    new RegExp(`^${instructions}$`),
    new RegExp(`^${skills}/(?:object|promote|github/(?:preview|install|updates|update))$`),
    new RegExp(`^${memories}/${id}/restore$`),
    new RegExp(`^${fileTransfers}(?:/[a-f0-9]{24}/finalize)?$`),
  ],
  PUT: [
    /^\/agent\/auto-mode\/bypass$/,
    new RegExp(`^${providerConnection}/access$`),
    /^\/auth\/me\/avatar$/,
    new RegExp(
      `^${team}/(?:avatar|allowed-email-domains|personal-computers|agent-runtime|favorites|runtime-fallbacks/${runtimeId})$`,
    ),
    new RegExp(`^${conversation}/(?:avatar/image|transcript|watch)$`),
    new RegExp(`^${device}/(?:share|box/access)$`),
    new RegExp(`^${computer}/auto-install$`),
    new RegExp(`^${team}/binding-share-default$`),
  ],
  PATCH: [
    /^\/agent\/proactive$/,
    new RegExp(`^${providerConnection}$`),
    new RegExp(`^${project}$`),
    /^\/agent\/boards\/[a-f0-9-]{36}(?:\/(?:columns|cards)\/[a-f0-9-]{36})?$/,
    /^\/auth\/me(?:\/code)?$/,
    new RegExp(`^${team}(?:/members/[a-f0-9]{24})?$`),
    new RegExp(
      `^${conversation}/(?:access|title|avatar|archive|credentials|model-config|chief-of-staff|bot-instructions|lead|project-organization)$`,
    ),
    new RegExp(`^${conversation}/goals/[a-f0-9-]{36}(?:/coordinator)?$`),
    new RegExp(`^${runtime}$`),
    new RegExp(`^${device}(?:/agents/${id})?$`),
    new RegExp(`^${trigger}$`),
    new RegExp(`^${instructions}/[a-f0-9]{24}$`),
  ],
  DELETE: [
    /^\/agent\/bot-imports\/[a-f0-9]{64}\/stage$/,
    new RegExp(`^${team}/website-credentials/${id}$`),
    new RegExp(`^${watches}/[a-f0-9]{24}$`),
    new RegExp(`^${providerConnection}$`),
    new RegExp(`^${team}/composio-connectors/[a-f0-9]{24}$`),
    /^\/agent\/boards\/[a-f0-9-]{36}\/(?:columns|cards)\/[a-f0-9-]{36}$/,
    new RegExp(`^${conversation}$`),
    new RegExp(`^/slack/(?:mappings|user-mappings)/${id}/${id}$`),
    new RegExp(`^/lark/(?:mappings|user-mappings)/${id}$`),
    /^\/auth\/(?:me\/avatar|sessions(?:\/(?:current|[a-f0-9]{24}))?)$/,
    new RegExp(`^${team}(?:/avatar|/(?:members|invitations)/[a-f0-9]{24})?$`),
    new RegExp(`^${conversation}/(?:parent|watch)$`),
    new RegExp(`^${conversation}/(?:agents|participants|queue|resources)/${id}$`),
    new RegExp(`^${runtime}(?:/(?:login|sign-in-requests))?$`),
    new RegExp(`^${device}(?:/box|/agents/${id})?$`),
    new RegExp(`^${instabox}/[a-f0-9]{24}$`),
    new RegExp(`^${trigger}$`),
    new RegExp(`^${instructions}/[a-f0-9]{24}$`),
    new RegExp(`^${skills}/(?:object|skill)$`),
    new RegExp(`^${memories}/${id}$`),
  ],
}
