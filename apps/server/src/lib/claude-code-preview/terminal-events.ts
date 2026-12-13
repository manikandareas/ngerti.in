import { OpenAbAcpClient } from './openab-acp-client'
import type { WSEvents, WSContext } from 'hono/ws'

export function terminalEvents({
  start,
  close,
  terminalId,
  managed,
  isStopped,
  isReady,
  getClient,
  onTerminate,
}: {
  start: (ws: WSContext) => Promise<void>
  close: () => void
  terminalId: string
  managed: boolean
  isStopped: () => boolean
  isReady: () => boolean
  getClient: () => OpenAbAcpClient | undefined
  onTerminate: () => void
}): WSEvents {
  let pending = 0

  return {
    onOpen(_event, ws) {
      void start(ws).catch(() => {
        close()
        ws.close()
      })
    },
    onMessage(event, ws) {
      // JSON can encode one input byte as six characters (for example \u0000).
      // Reject only this oversized frame; the PTY and its tab remain usable.
      if (typeof event.data === 'string' && event.data.length > 6 * 16384 + 64) return
      if (isStopped() || typeof event.data !== 'string' || ++pending > 32) {
        close()
        ws.close()

        return
      }
      void (async () => {
        if (isStopped()) return
        const value = JSON.parse(event.data as string) as {
          type: string
          sequence?: number
          data?: string
          cols?: number
          rows?: number
        }

        if (!isReady() && value.type !== 'ack') throw new Error('Terminal is not ready')
        if (value.type === 'terminate' && managed) {
          onTerminate()
          await getClient()?.terminalRequest('close', { terminalId })
        } else if (value.type === 'detach' && managed) {
          close()
          ws.close()
        } else if (value.type === 'ack' && Number.isSafeInteger(value.sequence))
          await getClient()?.terminalRequest('ack', { terminalId, sequence: value.sequence })
        else if (value.type === 'input' && typeof value.data === 'string') {
          if (Buffer.byteLength(value.data, 'utf8') > 16384) return
          await getClient()?.terminalRequest('input', { terminalId, data: value.data })
        } else if (
          value.type === 'resize' &&
          Number.isInteger(value.cols) &&
          Number.isInteger(value.rows)
        )
          await getClient()?.terminalRequest('resize', {
            terminalId,
            cols: value.cols,
            rows: value.rows,
          })
        else throw new Error('Invalid terminal frame')
      })()
        .catch(() => {
          close()
          ws.close()
        })
        .finally(() => {
          pending--
        })
    },
    onClose: close,
    onError: close,
  }
}
