import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'

import {
  forgetWorkspaceLogin,
  rememberWorkspaceLogin,
  sessionCookie,
  workspaceAccounts,
} from './workspace-accounts'

export { sessionCookie } from './workspace-accounts'

const prefix = '/_workspace'
const signInRoutes = new Set(['/auth/email/verify-code', '/auth/mfa/verify'])
const publicRoutes = new Set(['POST /auth/email/request-code'])
const team = '/teams/[a-f0-9]{24}'
const id = '[A-Za-z0-9_-]{1,200}'
const conversation = `/agent/conversations/${id}`
const trigger = '/agent/triggers/[a-f0-9]{24}'
const runtimes = `${team}/agent-runtimes`
const runtimeId = '[A-Za-z0-9_-]{1,320}'
const runtime = `${runtimes}/${runtimeId}`
const device = '/agent/devices/[A-Za-z0-9_-]{1,128}'
const computer = `${team}/computers/[A-Za-z0-9_-]{1,128}`
const instabox = `${team}/instabox-accounts`
const instructions = `${team}/instructions`
const skills = `${team}/skills`
const memories = '/agent/memories'
const personalCredential =
  '/personal-credentials/(?:github|linear|gmail|google-drive|google-calendar)'
const googleClient = `${team}/google-oauth-client`
const sonarqube = `${team}/sonarqube-integrations`
const sonarqubeBinding = `${sonarqube}/[a-f0-9]{24}`
const notion = `${team}/notion-integrations`
const lark = `${team}/lark-installations`
const slack = `${team}/slack-installations`
const discord = `${team}/discord-installations`
const teamOAuth = `${team}/(?:linear-workspaces|asana-accounts|jira-sites|sentry-accounts|gitlab-bindings|plaud-accounts|trello-integrations|posthog-integrations)`
const teamOAuthState = '[a-f0-9]{48}'
const githubInstallations = `${team}/github-installations`
const githubInstallation = `${githubInstallations}/[0-9]{1,16}`
const githubRepo = `${githubInstallation}/repositories/[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}`
const gitlab = `${team}/gitlab-bindings`
const gitlabProjects = `${gitlab}/[a-f0-9]{24}/projects`
const linearBinding = `${team}/linear-workspaces/[a-f0-9]{24}`
const posthog = `${team}/posthog-integrations`
const resend = `${team}/resend-integrations`
const grafana = `${team}/grafana-instances`
const betterstack = `${team}/betterstack-integrations`
const betterstackBinding = `${betterstack}/[a-f0-9]{24}`
const posthogBinding = `${posthog}/[a-f0-9]{24}`
const teamTools = `${team}/(?:architecture-diagrams|designs|dashboards)`
const toolResource = `${teamTools}/[a-f0-9]{24}`
const designResource = `${team}/designs/[a-f0-9]{24}`
const dashboardResource = `${team}/dashboards/[a-f0-9]{24}`
const dashboardPanel = `${dashboardResource}/panels/[a-f0-9]{24}`
const fileTransfers = `${team}/file-transfers`
const fileGroup = '[a-f0-9]{24}'
const downloadGroup = new RegExp(
  `^(?:(?:/agent-sessions/${id})?${fileTransfers}/${fileGroup}/download|${conversation}/attachments/${fileGroup})$`,
)
const fileBytesPrefix = '/file-bytes'
const teamZipExport = new RegExp(`^${team}/migration/export$`)
const auditExport = '/agent-journal/export'
const connectorAccessCollections = [
  'asana-accounts',
  'betterstack-integrations',
  'cloudflare-accounts',
  'github-installations',
  'gitlab-bindings',
  'grafana-instances',
  'hetzner-accounts',
  'jira-sites',
  'linear-workspaces',
  'linode-accounts',
  'notion-integrations',
  'plaud-accounts',
  'posthog-integrations',
  'resend-integrations',
  'secureframe-integrations',
  'sentry-accounts',
  'sonarqube-integrations',
  'tailscale-clients',
  'trello-integrations',
  'uptime-kuma-instances',
  'vanta-integrations',
].join('|')
const connectorAccess = `${team}/(?:${connectorAccessCollections})/[\\w-]{1,64}/access`
const onpremAccess = `${team}/onprem-clusters/[\\w-]{1,64}/member-access`
const routes: Record<string, RegExp[]> = {
  GET: [
    new RegExp(`^${team}/composio-connectors(?:/catalog)?$`),
    new RegExp(`^(?:${grafana}|${betterstack}|${team}/monitoring/overview)$`),
    new RegExp(`^${betterstackBinding}/(?:uptime/(?:monitors|heartbeats|incidents)|telemetry/(?:dashboards|sources|collectors))$`),
    new RegExp(`^${resend}$`),
    new RegExp(`^(?:${posthog}/scope-catalog|${posthogBinding}/available-projects)$`),
    new RegExp(`^${linearBinding}/(?:issues/${id}|teams(?:/${id}/issues)?)$`),
    new RegExp(`^${gitlab}/namespaces$`),
    new RegExp(`^${gitlabProjects}(?:/[0-9]+/(?:merge-requests|pipelines))?$`),
    /^\/agent\/bot-imports\/(?:export-skill|[a-f0-9]{64})$/,
    new RegExp(`^(?:${slack}(?:/status|/channels)?|${discord})$`),
    /^\/slack\/(?:mappings|user-mappings(?:\/me)?)$/,
    new RegExp(`^(?:${notion}|${lark}(?:/status)?)$`),
    /^\/lark\/(?:mappings|available-chats|user-mappings)$/,
    /^\/agent\/(?:plans(?:\/[0-9]+)?|plan-approval-policy)$/,
    new RegExp(`^${teamTools}(?:/[a-f0-9]{24})?$`),
    new RegExp(`^${designResource}/stamp$`),
    new RegExp(`^${dashboardPanel}/alert$`),
    /^\/(?:auth\/me|teams(?:\/discoverable)?|invitations)$/,
    /^\/auth\/sessions$/,
    new RegExp(`^${githubInstallations}(?:/install-url)?$`),
    new RegExp(`^${githubInstallation}/repositories$`),
    new RegExp(`^${githubRepo}/(?:pulls(?:/[0-9]+)?|actions/runs)$`),
    new RegExp(
      `^${team}/(?:members|invitations|favorites|home-layout|agent-runtimes|agent-changes|runtime-fallbacks|agent-activity|agent-stats|usage/query)$`,
    ),
    /^\/agent\/(?:conversations|channels\/mentions|credential-options|devices|triggers|board)$/,
    new RegExp(`^/agent-journal(?:/${id})?$`),
    new RegExp(
      `^${conversation}(?:/(?:agents|participants|messages|model-config|goals|queue|resources|runtime-move|file-source|attachments/${id}))?$`,
    ),
    new RegExp(`^${runtime}/(?:model-config|status|metrics|login)$`),
    new RegExp(`^${runtime}/files(?:/content)?$`),
    new RegExp(`^${runtimes}/quota(?:/history)?$`),
    new RegExp(`^${device}/(?:share|access-audit|runtime-activity|audit)$`),
    /^\/agent\/devices\/share-approvals\/mine$/,
    new RegExp(`^${team}/box-usage(?:/history)?$`),
    new RegExp(`^${team}/box-billing/subscription$`),
    new RegExp(`^${instabox}(?:/[a-f0-9]{24})?$`),
    new RegExp(`^${instructions}$`),
    new RegExp(`^${skills}/(?:manifest|objects|object|history)$`),
    new RegExp(`^${memories}(?:/(?:${id}|(?:attribution|ingest)/${id}))?$`),
    new RegExp(`^(?:${team}/connectors|/personal-credentials|${googleClient})$`),
    new RegExp(
      `^(?:${sonarqube}|${sonarqubeBinding}/projects|${connectorAccess}|${onpremAccess})$`,
    ),
    new RegExp(`^${trigger}$`),
    new RegExp(`^${teamOAuth}$`),
    new RegExp(`^${fileTransfers}/[a-f0-9]{24}/download$`),
    new RegExp(`^/agent-sessions/${id}${fileTransfers}/(?:downloads|[a-f0-9]{24}/download)$`),
  ],
  POST: [
    new RegExp(`^${team}/composio-connectors(?:/custom|/[a-f0-9]{24}/refresh)?$`),
    new RegExp(`^(?:${grafana}|${betterstack})$`),
    new RegExp(`^${resend}$`),
    new RegExp(`^${team}/voice-transcriptions$`),
    new RegExp(`^${runtime}/models/refresh$`),
    /^\/agent\/bot-imports\/(?:preview|[a-f0-9]{64}\/apply)$/,
    new RegExp(`^(?:${slack}/start-oauth|${discord}/(?:start-oauth|start-link))$`),
    new RegExp(`^${notion}$`),
    /^\/lark\/pair-code$/,
    new RegExp(`^${teamTools}$`),
    new RegExp(`^${designResource}/ops$`),
    new RegExp(`^${dashboardResource}/(?:refresh|panels)$`),
    new RegExp(`^${dashboardPanel}/execute$`),
    new RegExp(`^${githubInstallations}$`),
    /^\/(?:teams|teams\/discoverable\/[a-f0-9]{24}\/join|invitations\/[a-f0-9]{24}\/(?:accept|reject))$/,
    new RegExp(`^${team}/(?:invitations(?:/[a-f0-9]{24}/resend)?|leave)$`),
    teamZipExport,
    /^\/teams\/migration\/(?:preview|import)$/,
    /^\/agent\/(?:channels|bots|chat|devices\/(?:join-tokens|boxes)|board|triggers)$/,
    new RegExp(`^${device}/(?:agents|box/(?:pause|resume))$`),
    new RegExp(`^${computer}/(?:app-update|clear-caches)$`),
    new RegExp(`^${team}/runtime-desktop/(?:${id}|runtime/${runtimeId})$`),
    new RegExp(`^${team}/box-billing/page$`),
    new RegExp(`^${instabox}$`),
    new RegExp(`^${trigger}/test-fire$`),
    /^\/agent\/board\/[a-f0-9-]{36}\/(?:start|resume|stop)$/,
    new RegExp(`^/agent/chat/${id}/(?:abort|report-failure)$`),
    new RegExp(
      `^${conversation}/(?:agents(?:/${id}/wake)?|participants|channel-messages|bot-onboarding|bot|read|runtime|forks|edit-forks|cancel-runtime|steer)$`,
    ),
    new RegExp(`^${conversation}/decisions/${id}/(?:answer|snooze|resolve)$`),
    new RegExp(`^${conversation}/messages/${id}/(?:retract|feedback)$`),
    new RegExp(`^${runtimes}/(?:probe-provider|external|pair)$`),
    new RegExp(`^${runtime}/(?:login(?:/code)?|sign-in-requests|update)$`),
    new RegExp(`^${runtime}/files/transfer$`),
    new RegExp(`^${instructions}$`),
    new RegExp(`^${skills}/(?:object|promote|github/(?:preview|install|updates|update))$`),
    new RegExp(`^${memories}/${id}/restore$`),
    new RegExp(`^${sonarqube}$`),
    new RegExp(`^${personalCredential}/(?:start|complete)$`),
    new RegExp(`^${teamOAuth}/start-oauth$`),
    new RegExp(`^${team}/connector-oauth/${teamOAuthState}/complete$`),
    new RegExp(`^${fileTransfers}(?:/[a-f0-9]{24}/finalize)?$`),
  ],
  PUT: [
    new RegExp(`^${posthogBinding}/projects$`),
    /^\/slack\/(?:mappings|user-mappings(?:\/self)?)$/,
    new RegExp(`^${lark}$`),
    /^\/lark\/mappings$/,
    /^\/agent\/plan-approval-policy$/,
    new RegExp(`^${toolResource}$`),
    new RegExp(`^${dashboardPanel}(?:/alert)?$`),
    /^\/auth\/me\/avatar$/,
    new RegExp(
      `^${team}/(?:avatar|allowed-email-domains|agent-runtime|favorites|home-layout/(?:personal|team)|runtime-fallbacks/${runtimeId})$`,
    ),
    new RegExp(`^${conversation}/(?:avatar/image|transcript|watch)$`),
    new RegExp(`^${device}/(?:share|box/access)$`),
    new RegExp(`^${computer}/auto-install$`),
    new RegExp(
      `^(?:${googleClient}|${team}/binding-share-default|${connectorAccess}|${onpremAccess})$`,
    ),
  ],
  PATCH: [
    new RegExp(`^${betterstackBinding}$`),
    /^\/agent\/plans\/[0-9]+$/,
    /^\/auth\/me$/,
    new RegExp(`^${team}(?:/members/[a-f0-9]{24})?$`),
    new RegExp(`^${conversation}/(?:access|title|avatar|archive|credentials|model-config)$`),
    new RegExp(`^${conversation}/goals/[a-f0-9-]{36}(?:/coordinator)?$`),
    new RegExp(`^${runtime}$`),
    new RegExp(`^${device}(?:/agents/${id})?$`),
    new RegExp(`^${trigger}$`),
    new RegExp(`^${instructions}/[a-f0-9]{24}$`),
  ],
  DELETE: [
    new RegExp(`^${team}/composio-connectors/[a-f0-9]{24}$`),
    new RegExp(`^${conversation}$`),
    new RegExp(`^(?:${grafana}/[a-f0-9]{24}|${betterstackBinding})$`),
    new RegExp(`^${resend}/[a-f0-9]{24}$`),
    new RegExp(`^(?:${slack}(?:/start-oauth/${teamOAuthState})?|${discord}(?:/oauth/${teamOAuthState})?)$`),
    new RegExp(`^/slack/(?:mappings|user-mappings)/${id}/${id}$`),
    new RegExp(`^(?:${notion}/[a-f0-9]{24}|${lark})$`),
    new RegExp(`^/lark/(?:mappings|user-mappings)/${id}$`),
    new RegExp(`^${toolResource}$`),
    new RegExp(`^${dashboardPanel}(?:/alert)?$`),
    new RegExp(`^${githubInstallation}$`),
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
    new RegExp(`^(?:${personalCredential}|${googleClient})$`),
    new RegExp(`^${sonarqubeBinding}$`),
    new RegExp(`^${teamOAuth}/(?:[a-f0-9]{24}|start-oauth/${teamOAuthState})$`),
  ],
}

export function workspaceClient(dispatch: (request: Request) => Response | Promise<Response>) {
  const client = new Hono()

  client.all('*', async (c) => {
    const request = c.req.raw
    const acceptClient = request.headers.get('x-ngertiin-client') === 'workspace'
    const site = request.headers.get('sec-fetch-site')
    const url = new URL(request.url)
    const method = request.method
    const path = url.pathname.slice(prefix.length)
    const isFileBytes = method === 'GET' && path.startsWith(`${fileBytesPrefix}/`)
    if ((!acceptClient && !isFileBytes) || (site && site !== 'same-origin')) return c.body(null, 403)
    const target = isFileBytes ? path.slice(fileBytesPrefix.length) : path
    if (isFileBytes && !downloadGroup.test(target)) return c.body(null, 404)
    const startsSession = method === 'POST' && signInRoutes.has(target)
    // Only this renderer route reads the browser cookie. The rest of the
    // upstream API keeps its existing bearer-token authentication.
    const options = {
      httpOnly: true,
      sameSite: 'Strict' as const,
      path: prefix,
      secure: url.protocol === 'https:' || request.headers.get('origin')?.startsWith('https://'),
    }
    const token = getCookie(c, sessionCookie)
    if (
      !startsSession &&
      !publicRoutes.has(`${method} ${target}`) &&
      !routes[method]?.some((route) => route.test(target))
    )
      return (await workspaceAccounts(c, target, dispatch, options, token)) ?? c.body(null, 404)
    const headers = new Headers()
    if (isFileBytes) {
      if (!token) return c.body(null, 401)
      headers.set('x-atlas-file-bytes', url.searchParams.get('mode') === 'zip' ? 'zip' : '1')
      const range = request.headers.get('range')
      if (range) headers.set('range', range)
    }
    const contentType = request.headers.get('content-type')
    const userAgent = request.headers.get('user-agent')
    const accept = request.headers.get('accept')
    const locale = request.headers.get('x-atlas-locale')
    if (contentType) headers.set('content-type', contentType)
    if (userAgent) headers.set('user-agent', userAgent)
    if (accept) headers.set('accept', accept)
    if (locale) headers.set('x-atlas-locale', locale)
    const exportTeam = method === 'POST' && teamZipExport.test(target)
    if (
      method === 'POST' &&
      (exportTeam || target === '/teams/migration/preview' || target === '/teams/migration/import')
    ) {
      const account = request.headers.get('x-migration-account')
      if (!account) return c.body(null, 400)
      headers.set('x-migration-account', account)
      for (const key of ['content-length', 'x-migration-sha256', 'x-migration-source-member']) {
        const value = request.headers.get(key)
        if (value && !exportTeam) headers.set(key, value)
      }
    }
    if (token) headers.set('authorization', `Bearer ${token}`)
    headers.set('x-atlas-client', 'Ngertiin workspace')
    url.pathname = target
    const response = await dispatch(
      new Request(url.toString(), { method, headers, body: request.body, signal: request.signal }),
    )
    if (isFileBytes) return response
    c.header('cache-control', 'no-store')

    if (startsSession && response.ok) {
      const session = (await response.json()) as { token?: string; user?: { id: string } }
      if (!session.token || !session.user) return c.body(null, 502)
      await rememberWorkspaceLogin(c, dispatch, options, token, { token: session.token, user: session.user })
      return c.json(session.user)
    }
    if (
      method === 'DELETE' &&
      target === '/auth/sessions/current' &&
      (response.ok || response.status === 401 || response.status === 404)
    ) {
      forgetWorkspaceLogin(c, options, token)
      return c.body(null, 204)
    }
    c.header('content-type', response.headers.get('content-type') ?? undefined)
    if ((exportTeam || target === auditExport) && response.ok) {
      c.header('content-length', response.headers.get('content-length') ?? undefined)
      c.header('content-disposition', response.headers.get('content-disposition') ?? undefined)
      if (target === auditExport)
        for (const key of ['x-audit-session-count', 'x-audit-event-count', 'x-audit-file-count'])
          c.header(key, response.headers.get(key) ?? undefined)
    }
    if (response.headers.get('content-type')?.startsWith('text/event-stream'))
      c.header('x-accel-buffering', 'no')
    return new Response(response.body, {
      status: response.status,
      headers: c.res.headers,
    })
  })
  return client
}
