import { z } from 'zod'

import { config } from '@/config'
import { recordDevEmail } from '@/lib/dev-inbox'

/** For values placed in an email's HTML. */
export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  )
}

export type SendEmailInput = {
  to: string
  subject: string
  html: string
  text: string
}

/** The provider refused the address itself: no retry can deliver to it. */
export class InvalidRecipientError extends Error {}

const receipt = z.object({ id: z.string().min(1).max(256) })

export function isEmailConfigured(): boolean {
  return Boolean(config.email.resendApiKey && config.email.from)
}

export async function sendEmail(
  input: SendEmailInput,
  sender: 'from' | 'authFrom' | 'notificationFrom' | 'alertFrom' = 'from',
): Promise<string | undefined> {
  if (config.cloud?.loginInvite && (sender !== 'authFrom' || !config.cloud.loginInvite(input.to)))
    throw new InvalidRecipientError('Only invited sign-in mail is enabled')
  const { resendApiKey: apiKey } = config.email
  const from = config.email[sender] || config.email.from

  recordDevEmail({ to: input.to, subject: input.subject, text: input.text })

  if (!apiKey || !from) {
    throw new Error('Email delivery is not configured (RESEND_API_KEY / NGERTIIN_EMAIL_FROM)')
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
    signal: AbortSignal.timeout(15_000),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    const detail = body ? ` — ${body.slice(0, 200)}` : ''

    // Resend answers 422 "Invalid `to` field" for an address it won't accept.
    // Matched on that wording: if it changes, the send fails as a retryable 503
    // instead, as before.
    if (res.status === 422 && body.includes('`to`')) {
      throw new InvalidRecipientError(`Resend refused the recipient${detail}`)
    }
    throw new Error(`Resend send failed: HTTP ${String(res.status)}${detail}`)
  }

  // A missing receipt must not trigger a second send after a successful POST.
  return receipt.safeParse(await res.json().catch(() => null)).data?.id
}
