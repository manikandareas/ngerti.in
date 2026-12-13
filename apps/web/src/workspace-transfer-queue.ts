import { workspaceErrorReason } from './workspace-error-reason.ts'
type Waiter = { start: () => void; cancel: () => void }

/** Limit concurrent archive building and file uploads across all workspace panes. */
export function createAttachmentTransferQueue(limit = 2) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('Invalid attachment transfer limit.')
  let active = 0
  const waiting: Waiter[] = []

  async function acquire(signal: AbortSignal) {
    signal.throwIfAborted()
    if (active < limit) {
      active++

      return
    }
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        start() {
          signal.removeEventListener('abort', waiter.cancel)
          resolve()
        },
        cancel() {
          const index = waiting.indexOf(waiter)

          if (index >= 0) waiting.splice(index, 1)
          signal.removeEventListener('abort', waiter.cancel)
          reject(workspaceErrorReason(signal.reason, true))
        },
      }

      waiting.push(waiter)
      signal.addEventListener('abort', waiter.cancel, { once: true })
    })
  }

  function release() {
    const next = waiting.shift()

    if (next) next.start()
    else active--
  }

  return {
    async run<T>(signal: AbortSignal, transfer: (signal: AbortSignal) => Promise<T>): Promise<T> {
      await acquire(signal)
      try {
        signal.throwIfAborted()

        return await transfer(signal)
      } finally {
        release()
      }
    },
  }
}

export const workspaceAttachmentTransfers = createAttachmentTransferQueue()
