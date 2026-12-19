import type { IpcVncChannel } from '../lib/ipcVncChannel'

/** How long a connected desktop has to show its first picture. */
const FIRST_PICTURE_MS = 8_000

/**
 * Calls `shown` once noVNC's canvas has a non-transparent pixel after a binary
 * frame arrives, or `failed` if none comes within `FIRST_PICTURE_MS`.
 * Driven by incoming frames + rAF rather than 250ms `getImageData` polling.
 */
export function awaitDesktopPicture(
  host: HTMLElement,
  channel: IpcVncChannel,
  shown: () => void,
  failed: () => void,
): () => void {
  let done = false
  let rafId: number | null = null
  const cleanup = () => {
    window.clearTimeout(timeout)
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (channel.onframe === scheduleCheck) channel.onframe = undefined
  }
  const finish = (cb: () => void) => {
    if (done) return
    done = true
    cleanup()
    cb()
  }
  const check = () => {
    rafId = null
    if (done) return
    const canvas = host.querySelector('canvas')
    const drawn = canvas?.width
      ? canvas.getContext('2d')?.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3]
      : 0

    if (drawn) finish(shown)
  }
  const scheduleCheck = () => {
    if (done || rafId !== null) return
    rafId = window.requestAnimationFrame(check)
  }
  const timeout = window.setTimeout(() => finish(failed), FIRST_PICTURE_MS)

  channel.onframe = scheduleCheck
  // Check once immediately in case the first frame already landed before `connect` fired.
  scheduleCheck()

  return () => {
    done = true
    cleanup()
  }
}
