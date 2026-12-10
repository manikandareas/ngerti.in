import { config } from '@/config'

export type DevInboxMessage = { to: string; subject: string; text: string; receivedAt: string }

// shortcut: in-memory, so a backend restart (including --watch reloads) empties it; fine for local OTPs.
const messages: DevInboxMessage[] = []
const MAX_MESSAGES = 200

/** Development-only local inbox: config.email.devLogOtp is already forced off in production. */
export function devInboxEnabled(): boolean {
  return config.email.devLogOtp
}

export function recordDevEmail(message: Omit<DevInboxMessage, 'receivedAt'>): void {
  if (!devInboxEnabled()) return
  messages.unshift({ ...message, receivedAt: new Date().toISOString() })
  messages.length = Math.min(messages.length, MAX_MESSAGES)
}

export function listDevEmails(): DevInboxMessage[] {
  return messages
}
