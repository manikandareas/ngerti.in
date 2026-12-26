import { File } from 'expo-file-system'
import {
  clearSharedPayloads,
  getResolvedSharedPayloadsAsync,
  getSharedPayloads,
} from 'expo-sharing'

import { MAX_FILE_BYTES } from '../../api/files'
import { copy } from '../../copy'

import type { Outgoing } from '../chat/types'
import type { SharePayload } from 'expo-sharing'

/** A second share can arrive before the first screen finishes closing. */
export function discardShare(original: SharePayload[]) {
  try {
    const current = getSharedPayloads()

    if (
      current.length === original.length &&
      current.every(
        ({ value, shareType }, i) =>
          value === original[i].value && shareType === original[i].shareType,
      )
    )
      clearSharedPayloads()
  } catch {
    // The extension's temporary storage may already be gone.
  }
}

/** A link is text for the Bot. Do not follow it on the phone. */
export async function incoming(raw = getSharedPayloads()): Promise<Outgoing | string> {
  const text = raw
    .filter(({ shareType }) => shareType === 'text' || shareType === 'url')
    .map(({ value }) => value)
    .join('\n')
  const words = copy().chat
  const attachments = raw.filter(({ shareType }) => shareType !== 'text' && shareType !== 'url')

  if (!attachments.length && text.trim()) return { text, files: [] }
  // The native resolver fetches every URL in a mixed share, even when only the file is needed.
  if (attachments.length !== 1 || raw.some(({ shareType }) => shareType === 'url'))
    return words.pickFailed
  const [attachment] = attachments
  const resolved = await getResolvedSharedPayloadsAsync()
  const item = resolved.find(
    ({ value, shareType }) => value === attachment.value && shareType === attachment.shareType,
  )

  if (!item?.contentUri?.startsWith('file:/')) return words.pickFailed
  const file = new File(item.contentUri)
  const fileName = item.originalName ?? file.name
  const size = file.size

  if (!file.exists || !size) return words.pickFailed
  if (size > MAX_FILE_BYTES) return words.tooBig(fileName)

  return {
    text,
    files: [{ uri: file.uri, fileName, size, mediaType: item.contentMimeType ?? item.mimeType }],
  }
}
