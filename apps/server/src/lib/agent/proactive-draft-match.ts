import { occurrenceId } from './proactive-store'

export type Args = Record<string, unknown>
export type Execute = (tool: string, args: Args) => Promise<unknown>
const object = (value: unknown): Args => (value && typeof value === 'object' ? (value as Args) : {})

export const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
export function address(value: unknown) {
  const source = text(value).toLowerCase()
  const start = source.lastIndexOf('<')

  return start >= 0 && source.endsWith('>') ? source.slice(start + 1, -1).trim() : source
}
export const body = (value: unknown) =>
  text(value)
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/\r\n/g, '\n')
    .trim()
export const digest = (to: unknown, subject: unknown, content: unknown) =>
  occurrenceId(address(to), text(subject), body(content))

function resultData(response: Args) {
  if (response.error || response.successful === false || response.success === false) return
  const data = object(response.data ?? response)

  if (data.error || data.successful === false || data.success === false) return

  return object(data.response_data ?? data)
}

export function createdDraftId(result: unknown) {
  const data = resultData(object(result))

  if (!data) return

  return text(data.id ?? data.draft_id ?? object(data.draft).id) || undefined
}

type ExpectedDraft = {
  canMatch: boolean
  threadDigest?: string
  startedAt: Date
  fingerprint: string
}

function draftTime(stamp: unknown) {
  const value = Number(stamp)

  if (!value) return Date.parse(text(stamp))

  return value < 1e12 ? value * 1000 : value
}

function matchingId(entry: ExpectedDraft, draft: Args) {
  const message = object(draft.message)
  const thread = text(draft.thread_id ?? draft.threadId ?? message.threadId ?? message.thread_id)
  const at = draftTime(draft.timestamp ?? message.internalDate ?? draft.date)

  if (entry.threadDigest && occurrenceId(thread) !== entry.threadDigest) return
  if (!Number.isFinite(at) || at < entry.startedAt.getTime() - 1000) return
  if (extraRecipientsOrFiles(draft) || extraRecipientsOrFiles(message)) return
  const to = draft.recipient_email ?? draft.recipient ?? draft.to ?? message.to
  const content = draft.body ?? message.body

  // Missing content is never a match because canMatch requires both recipient and body.
  if (digest(to, draft.subject ?? message.subject, content) !== entry.fingerprint) return

  return text(draft.id ?? draft.draft_id)
}

/** The provider may lag. Absence, partial content, or multiple candidates cannot prove an outcome. */
export async function findDraft(entry: ExpectedDraft, execute: Execute) {
  if (!entry.canMatch) return
  const matches = new Set<string>()
  let page: string | undefined

  for (let i = 0; i < 3; i++) {
    const response = object(
      await execute('GMAIL_LIST_DRAFTS', {
        user_id: 'me',
        verbose: true,
        max_results: 50,
        ...(page ? { page_token: page } : {}),
      }),
    )
    const data = resultData(response)

    if (!Array.isArray(data?.drafts)) return
    for (const value of data.drafts) {
      const id = matchingId(entry, object(value))

      if (id) matches.add(id)
    }
    page = text(data.nextPageToken ?? data.next_page_token)
    if (!page) return matches.size === 1 ? [...matches][0] : undefined
  }
}

export function extraRecipientsOrFiles(values: Args) {
  return ['cc', 'bcc', 'attachment', 'attachments'].some((key) => {
    const value = values[key]

    return Array.isArray(value) ? value.length > 0 : Boolean(value)
  })
}
