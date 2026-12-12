// Composio webhook events: a new Gmail message or an expired connection becomes
// a proactive signal for the one Bot that hears about the account.
import { recordProactiveSignal } from '@/lib/agent/proactive-signals'
import { composioIdentity, connections } from '@/lib/composio-connectors'

import { composioAccounts, oneLine, receivingBot } from './proactive-mail'

// Never worth a signal: spam and the user's own mail.
const NOISE_LABELS = new Set(['SPAM', 'TRASH', 'DRAFT', 'SENT'])
// Mail the user rarely wants a reply drafted for; an email watch may still ask for it.
const CATEGORY_LABELS = new Set([
  'CATEGORY_PROMOTIONS',
  'CATEGORY_SOCIAL',
  'CATEGORY_UPDATES',
  'CATEGORY_FORUMS',
])

export type GmailMessage = {
  id?: string
  message_id?: string
  thread_id?: string
  label_ids?: string[]
  sender?: string
  subject?: string
  message_text?: string
  preview?: { body?: unknown }
}

/** Whether this mail is never worth a signal: spam or the user's own. */
export function isNoiseMail(message: Pick<GmailMessage, 'label_ids'>) {
  return (message.label_ids ?? []).some((label) => NOISE_LABELS.has(label))
}

/** Promotions, social, updates and forums: recorded only when an email watch matches. */
export function isCategoryMail(message: Pick<GmailMessage, 'label_ids'>) {
  return (message.label_ids ?? []).some((label) => CATEGORY_LABELS.has(label))
}

/** One line for the Bot: sender, subject and a short snippet. Never the body. */
export function emailSummary(message: GmailMessage) {
  const snippet = oneLine(
    typeof message.preview?.body === 'string' ? message.preview.body : message.message_text,
    200,
  )

  const sender = oneLine(message.sender, 80) || 'unknown sender'
  const subject = oneLine(message.subject, 100) || '(no subject)'

  const line = `Email from ${sender}: "${subject}"`

  return snippet ? `${line} — ${snippet}` : line
}

/**
 * A new Gmail message for a known account. The account must match both the connected
 * account and the Composio user id; anything else is ignored so Composio stops retrying.
 */
export async function onGmailMessage(
  meta: { connected_account_id?: string; user_id?: string },
  message: GmailMessage,
) {
  const accountId = meta.connected_account_id
  const messageId = message.message_id ?? message.id

  if (!accountId || !messageId) return 'ignored'
  const account = (await composioAccounts({ toolkit: 'gmail', accountId })).find(
    (row) => composioIdentity(row.teamId, row.userId) === meta.user_id,
  )

  if (!account) return 'ignored'
  if (isNoiseMail(message)) return 'filtered'
  const receiver = await receivingBot(account)

  if (!receiver || receiver.routine.proactive?.mail === false) return 'no_bot'
  const category = isCategoryMail(message)
  const recorded = await recordProactiveSignal({
    teamId: account.teamId,
    ownerId: receiver.bot.userId,
    sessionId: receiver.bot.sessionId,
    kind: 'email_received',
    severity: 'info',
    topicKey: `email:${message.thread_id ?? messageId}`,
    summary: emailSummary(message),
    ref: { type: 'email', id: messageId },
    dedupeKey: `email:${accountId}:${messageId}`,
    match: {
      ...(message.sender ? { from: message.sender } : {}),
      ...(message.subject ? { subject: message.subject } : {}),
      ...(message.thread_id ? { threadId: message.thread_id } : {}),
    },
    dropUnlessWatched: category,
  })

  return recorded || !category ? 'recorded' : 'filtered'
}

/** Composio says the account's sign-in expired: the Connector needs reconnecting. */
export async function onAccountExpired(accountId: string | undefined) {
  if (!accountId) return 'ignored'
  const accounts = await composioAccounts({ accountId })

  await connections().updateMany({ accountId }, { $set: { status: 'pending' } })
  for (const account of accounts) {
    const receiver = await receivingBot(account)

    if (!receiver) continue
    await recordProactiveSignal({
      teamId: account.teamId,
      ownerId: receiver.bot.userId,
      sessionId: receiver.bot.sessionId,
      kind: 'connection_expired',
      severity: 'info',
      topicKey: `connection:${accountId}`,
      summary: `The ${account.provider} connection's sign-in expired; the user must reconnect it in Connections.`,
      ref: { type: 'connection', id: account._id.toHexString() },
      dedupeKey: `connection_expired:${accountId}:${new Date().toISOString().slice(0, 10)}`,
    })
  }

  return 'recorded'
}

