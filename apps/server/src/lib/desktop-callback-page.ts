// Connector OAuth callbacks must not end in a bare 302 to the ngertiin:// deep
// link: a custom-scheme navigation never commits a document, so the provider's
// authorize page (and its submit spinner) would stay on screen forever. This
// page commits, then fires the same deep link from script.

import type { Context } from 'hono'
import type { WorkspaceOAuthReturn } from '@/lib/personal-credentials/workspace-return'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const PAGE_STYLE = `<style>
  *{box-sizing:border-box}
  body{font-family:Geist,-apple-system,'Segoe UI',Roboto,sans-serif;background:#18181b;color:#fff;display:flex;min-height:100vh;margin:0;align-items:center;justify-content:center;padding:24px}
  .card{background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:32px;width:400px;max-width:100%;text-align:center}
  h1{font-size:19px;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}
  p.sub{color:rgba(255,255,255,.65);font-size:13.5px;margin:0 0 20px;line-height:1.6}
  button.btn{border:0;cursor:pointer;font-family:inherit}
  .btn{display:inline-block;padding:10px 18px;border-radius:6px;background:#7d36ec;box-shadow:inset 0 -2px 0 #5621aa;color:#fff;font-size:14px;font-weight:500;text-decoration:none}
</style>`

export function desktopCallbackPage(deepLink: string): string {
  const href = escapeHtml(deepLink)
  const js = JSON.stringify(deepLink).replaceAll('<', '\\u003c')

  return `<!doctype html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Ngertiin</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
${PAGE_STYLE}</head>
<body><div class="card">
  <h1>Returning to Ngertiin&hellip;</h1>
  <p class="sub">You can close this window. If the app didn't open, use the button below.</p>
  <a class="btn" href="${href}">Open Ngertiin</a>
</div>
<script>location.href = ${js}</script>
</body></html>`
}

// Build the ngertiin://<host> deep link from params and return the landing page
// as the response. Shared by every connector's OAuth /setup callback so the
// escaping boundary and page markup live in exactly one place.
export function desktopCallbackResponse(
  c: Context,
  baseUrl: string,
  params: Record<string, string>,
) {
  const u = new URL(baseUrl)

  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)

  return c.html(desktopCallbackPage(u.toString()))
}

/** Returns only the one-time result to the renderer that opened the provider. */
export function workspaceOAuthResponse(
  c: Context,
  target: WorkspaceOAuthReturn,
  fragment: 'personal-credential' | 'team-connector',
  result: { provider: string; state: string; code?: string; error?: string },
) {
  const query = new URLSearchParams({ provider: result.provider, state: result.state })

  if (result.error) query.set('error', result.error)
  else if (result.code) query.set('code', result.code)
  const url = new URL(target.origin)

  if (target.kind === 'desktop') {
    url.pathname = '/_desktop/personal-credential/callback'
    url.search = query.toString()
  } else {
    url.hash = `${fragment}?${query}`
  }
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')

  return c.redirect(url.toString(), 303)
}

export function teamConnectorCallback(
  c: Context,
  provider: string,
  params: Record<string, string>,
  target?: WorkspaceOAuthReturn,
) {
  if (!target) return desktopCallbackResponse(c, `ngertiin://${provider}-callback`, params)

  return workspaceOAuthResponse(c, target, 'team-connector', {
    provider,
    state: params.state ?? '',
    code: params.code,
    error: params.error,
  })
}

/** Asks the person who finished GitHub's flow to confirm where the installation goes. */
export function githubInstallConfirmPage(args: {
  accountLogin: string
  teamName: string
  action: string
  state: string
}): string {
  return `<!doctype html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Ngertiin</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
${PAGE_STYLE}</head>
<body><div class="card">
  <h1>Connect GitHub to Ngertiin</h1>
  <p class="sub">Give the Ngertiin team <strong>${escapeHtml(args.teamName)}</strong> access to the GitHub App installation on <strong>${escapeHtml(args.accountLogin)}</strong>? Only continue if you started this from that team.</p>
  <form method="post" action="${escapeHtml(args.action)}">
    <input type="hidden" name="state" value="${escapeHtml(args.state)}" />
    <button class="btn" type="submit">Connect</button>
  </form>
</div></body></html>`
}
