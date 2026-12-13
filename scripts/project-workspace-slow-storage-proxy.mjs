// Disposable, loopback-only fixture for slow reads of actual signed MinIO objects.
import http from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
const server = http.createServer((request, response) => {
  const upstreamRequest = http.request(
    {
      hostname: '127.0.0.1',
      port: 32778,
      path: request.url,
      method: request.method,
      headers: request.headers,
    },
    async (upstream) => {
      response.writeHead(upstream.statusCode, upstream.headers)
      const slow =
        request.method === 'GET' &&
        upstream.statusCode === 200 &&
        Number(upstream.headers['content-length']) >= 1024 * 1024

      if (!slow) {
        upstream.pipe(response)

        return
      }
      const started = Date.now()
      let sent = 0

      console.log('fixture large object download started')
      response.on('close', () => {
        if (!response.writableEnded) upstream.destroy()
      })
      try {
        for await (const chunk of upstream) {
          for (let offset = 0; offset < chunk.length; offset += 65536) {
            const part = chunk.subarray(offset, offset + 65536)

            sent += part.length
            await delay(Math.max(0, started + Math.ceil((sent * 1000) / (96 * 1024)) - Date.now()))
            if (response.destroyed) return
            if (!response.write(part)) await once(response, 'drain')
          }
        }
        response.end()
        console.log('fixture large object download finished', sent, Date.now() - started)
      } catch {
        response.destroy()
      }
    },
  )

  upstreamRequest.on('error', () => response.destroy())
  request.pipe(upstreamRequest)
})

server.listen(32779, '127.0.0.1', () => console.log('fixture storage proxy ready'))
