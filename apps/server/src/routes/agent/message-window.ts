import { createHash } from 'node:crypto'

import type { serializeMessageDoc } from './errors'

/** The digest covers the viewer-facing representation, including edits and sender/feedback changes. */
export function messageWindow(
  messages: ReturnType<typeof serializeMessageDoc>[],
  baseIndex: number,
  known: string | undefined,
) {
  const hashes = messages.map((message) =>
    createHash('sha256').update(JSON.stringify(message)).digest('hex').slice(0, 32),
  )
  const [base, ...previous] = (known && known.length <= 6650 ? known : '').split(':')
  const offset = baseIndex - Number(base)
  let reused = 0

  if (
    known &&
    Number.isSafeInteger(offset) &&
    offset >= 0 &&
    previous.length <= 200 &&
    previous.every((hash) => /^[0-9a-f]{32}$/.test(hash))
  ) {
    while (reused < hashes.length && hashes[reused] === previous[offset + reused]) reused++
  }

  return {
    messages: messages.slice(reused),
    messagesFirstIndex: baseIndex + reused,
    messageWindow: { baseIndex, hashes, reused },
  }
}
