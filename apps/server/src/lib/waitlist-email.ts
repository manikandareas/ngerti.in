// The waitlist letters. No config or database here, because the draft gallery in
// apps/www (/gallery/emails) renders the same code.
const SELF_HOSTING =
  'https://github.com/manikandareas/ngerti.in/blob/main/apps/docs/self-hosting/install.mdx'

export type Letter = {
  subject: string
  /** Shown after the subject in an inbox. */
  preview: string
  /** `{email}` becomes the recipient's address. */
  paragraphs: string[]
  action?: { label: string; url: string }
  selfHosting?: boolean
}

/** Sent once, right after an address joins. `site` is the marketing site, for the demo link. */
export function joinedLetter(site?: string): Letter {
  return {
    subject: "You're on the Ngertiin waitlist",
    preview: "We'll email you when there's a spot.",
    paragraphs: [
      "You're on the list.",
      "Thanks for joining. We're opening hosted Ngertiin to a small group first, and we'll email you when there's a spot.",
      "You don't need to do anything until then.",
    ],
    ...(site ? { action: { label: 'Watch the demo', url: `${site}/#demo` } } : {}),
    selfHosting: true,
  }
}

export function invitedLetter(workspace: string, expiresAt: Date): Letter {
  return {
    subject: 'Your spot in Ngertiin is ready',
    preview: 'Verify your email to accept your invitation.',
    paragraphs: [
      'Your invitation is ready.',
      `Sign in with {email}, verify your address and create your first private workspace before ${expiresAt.toUTCString()}.`,
      'Your free 30-day Personal trial starts when you create the workspace. It includes 150 AI credits and 60 hours of Computer time. No card or paid subscription is required.',
    ],
    action: { label: 'Open Ngertiin', url: workspace },
  }
}

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => `&#${String(ch.codePointAt(0))};`)

const serif = "Georgia,'Iowan Old Style','Times New Roman',serif"

const paragraph = (html: string) =>
  `<p class="ink" style="margin:0 0 18px;font:18px/30px ${serif};color:#241f1a">${html}</p>`

/**
 * `assets` is the web app's origin, which serves the logo. Tables and inline
 * styles carry the layout, because Outlook and Gmail drop much of the rest.
 */
export function renderLetter(
  letter: Letter,
  { email, assets }: { email: string; assets: string },
): { subject: string; html: string; text: string } {
  const { action } = letter
  const reason = `You're getting this because ${email} joined the Ngertiin waitlist. Wasn't you? You can ignore this email.`
  const body = [
    'Hi,',
    ...letter.paragraphs.map((line) =>
      escape(line).replace('{email}', () => `<strong>${escape(email)}</strong>`),
    ),
    ...(action
      ? [
          `<a class="accent" href="${escape(action.url)}" style="color:#bd4412">${escape(action.label)}</a>`,
        ]
      : []),
    ...(letter.selfHosting
      ? [
          `Have your own server? <a class="ink" href="${SELF_HOSTING}" style="color:#241f1a">Self-host Ngertiin today</a>.`,
        ]
      : []),
  ]

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escape(letter.subject)}</title>
<style>
  @media (prefers-color-scheme: dark) {
    .page { background: #1c1814 !important; }
    .ink { color: #fafafa !important; }
    .soft { color: #bcbcbc !important; }
    .accent { color: #ffac82 !important; }
    .rule { border-color: #ffffff25 !important; }
  }
</style>
</head>
<body class="page" style="margin:0;padding:0;background:#fffaf3">
<div style="display:none;max-height:0;overflow:hidden">${escape(letter.preview)}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" bgcolor="#fffaf3"><tr><td align="center" style="padding:32px 14px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
  <tr><td style="padding:20px 24px 0">
    <img src="${escape(assets)}/ngertiin.png" width="48" height="48" alt="Ngertiin" style="display:block;margin:0 0 28px;border:0;border-radius:12px">
    ${body.map(paragraph).join('')}
    <p class="ink" style="margin:28px 0 0;font:italic 25px/30px ${serif};color:#241f1a">Manik</p>
    <p class="soft" style="margin:2px 0 36px;font:15px/24px ${serif};color:#6f655b">Ngertiin</p>
    <div class="rule" style="border-top:1px solid #e6dccf;padding-top:18px"><p class="soft" style="margin:0;font:13px/20px ${serif};color:#686868">${escape(reason)}</p></div>
  </td></tr>
</table>
</td></tr></table>
</body>
</html>`

  const text = [
    'Hi,',
    ...letter.paragraphs.map((line) => line.replace('{email}', () => email)),
    ...(action ? [`${action.label}: ${action.url}`] : []),
    ...(letter.selfHosting
      ? [`Have your own server? Self-host Ngertiin today: ${SELF_HOSTING}`]
      : []),
    'Manik\nNgertiin',
    reason,
  ].join('\n\n')

  return { subject: letter.subject, html, text }
}
