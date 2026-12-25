import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

export type Entry = { name: string; data: Uint8Array }
export type ExportMessage = Pick<
  AgentMessage,
  'role' | 'parts' | 'metadata' | 'turnKind' | 'createdAt'
>
export type ExportConversation = Pick<
  AgentConversation,
  'sessionId' | 'title' | 'kind' | 'createdAt'
>
type Part = Record<string, unknown>

const encoder = new TextEncoder()
const DATA_IMAGE = /^data:image\/([a-z0-9.+-]{1,20});base64,/i
const EXTENSIONS: Record<string, string> = { html: 'html', markdown: 'md', svg: 'svg' }

/** One path segment that is safe to unpack on any system. */
export function safeName(value: string, fallback: string) {
  const name = value
    .replace(/[\p{Cc}:*?"<>|/\\]/gu, '_')
    .slice(0, 80)
    .trim()
  let end = name.length

  // Windows drops trailing dots, and a name of only dots points at a folder above.
  while (name[end - 1] === '.' || name[end - 1] === ' ') end--

  return name.slice(0, end) || fallback
}

export function uniqueNames() {
  const used = new Set<string>()

  return (path: string) => {
    const dot = path.lastIndexOf('.')
    const split = dot > path.lastIndexOf('/') + 1 ? dot : path.length
    let name = path
    let n = 0

    while (used.has(name.toLowerCase())) {
      n++
      name = `${path.slice(0, split)} (${String(n)})${path.slice(split)}`
    }
    used.add(name.toLowerCase())

    return name
  }
}

/**
 * Only the owner's words and their own Bots' answers. Generated prompts, notices,
 * handoffs and anything another person wrote stay out.
 */
export function exportable(
  message: ExportMessage,
  isChannel: boolean,
  userId: string,
  ownBots: ReadonlySet<string>,
) {
  if (message.turnKind) return false
  if (!message.metadata) return true
  const metadata = parseMessageMetadata(message.metadata)

  if (!metadata || metadata.unattested) return false
  const { type, id, onBehalfOf } = metadata.sender

  if (type === 'user') return id === userId
  if (type === 'system') return false
  if (onBehalfOf) return onBehalfOf.id === userId

  return ownBots.has(id) && (isChannel || message.role === 'assistant')
}

function artifact(part: Part, id: string) {
  if (part.toolName !== 'render_artifact' || part.state === 'output-error') return
  const { title, kind, language, content } = (part.input ?? {}) as Part

  if (typeof content !== 'string' || !content || typeof kind !== 'string') return
  const code = typeof language === 'string' && /^[a-z0-9]{1,12}$/i.test(language) ? language : 'txt'
  const name = safeName(typeof title === 'string' ? title : '', id)

  return { name: `artifacts/${name}.${EXTENSIONS[kind] ?? code}`, data: encoder.encode(content) }
}

function image(part: Part) {
  const url = typeof part.url === 'string' ? part.url : ''
  const match = DATA_IMAGE.exec(url)

  if (!match?.[1]) return
  const type = match[1].toLowerCase()
  const name = safeName(typeof part.fileName === 'string' ? part.fileName : '', 'Image')
  const extension = { jpeg: 'jpg', 'svg+xml': 'svg' }[type] ?? type
  const named = /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}.${extension}`

  return {
    name: `images/${named}`,
    data: new Uint8Array(Buffer.from(url.slice(match[0].length), 'base64')),
  }
}

type Output = { text: string[]; entries: Entry[]; groups: Set<string> }

function addPart(output: Output, part: Part) {
  const data = part.data as Part | undefined

  if (part.type === 'text' && typeof part.text === 'string') output.text.push(part.text)
  else if (part.type === 'data-steering' && data) {
    if (typeof data.text === 'string') output.text.push(data.text)
    if (data.upload) addPart(output, data.upload as Part)
  } else if (part.type === 'transfer-upload' || part.type === 'transfer-download') {
    if (typeof part.groupId === 'string') output.groups.add(part.groupId)
  } else {
    const file = part.type === 'image' ? image(part) : artifact(part, 'artifact')

    if (file) output.entries.push(file)
  }
}

/** What one message adds: Markdown, its embedded files and the transfers it names. */
export function renderMessage(message: ExportMessage) {
  const output: Output = { text: [], entries: [], groups: new Set() }

  for (const part of message.parts)
    if (part && typeof part === 'object') addPart(output, part as Part)
  const author =
    parseMessageMetadata(message.metadata)?.sender.displayName ??
    (message.role === 'user' ? 'You' : 'Ngertiin')
  const body = [...output.text, ...output.entries.map(({ name }) => `[${name}]`)]
    .filter((text) => text.trim())
    .join('\n\n')

  return {
    entries: output.entries,
    groups: output.groups,
    markdown: body ? `## ${author} · ${message.createdAt.toISOString()}\n\n${body}\n\n` : '',
  }
}

export function conversationFolder({ title, sessionId }: ExportConversation) {
  return `conversations/${safeName(title, 'Untitled')} (${safeName(sessionId, 'chat').slice(0, 8)})`
}

export const utf8 = (text: string) => encoder.encode(text)
