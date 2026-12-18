import type { SocketEvent, SocketLike } from './tunnel-streams.ts'
import type { ProjectBrowserPool, Viewer, Write } from './project-browser.ts'
import type { BrowserInput, ProjectBrowserInit } from '../../../src/api/project-browser.ts'
export class ProjectBrowserStream implements SocketLike {
  readyState = 0
  private events = new Map<string, Set<(event: SocketEvent) => void>>()
  private opening = false
  private viewer?: Viewer
  private pool: ProjectBrowserPool
  private idle?: ReturnType<typeof setTimeout>
  constructor(pool: ProjectBrowserPool) {
    this.pool = pool
    queueMicrotask(() => {
      if (!this.readyState) {
        this.readyState = 1
        this.ping()
        this.emit('open', {})
      }
    })
  }
  private ping() {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.close(), 30000)
    this.idle.unref?.()
  }
  private emit(type: string, event: SocketEvent) {
    for (const fn of this.events.get(type) ?? []) fn(event)
  }
  addEventListener(type: string, fn: (event: SocketEvent) => void) {
    const listeners = this.events.get(type) ?? new Set()

    listeners.add(fn)
    this.events.set(type, listeners)
  }
  send(raw: string) {
    if (this.readyState !== 1) return
    try {
      const input = JSON.parse(raw) as ProjectBrowserInit | BrowserInput

      this.ping()
      if (input.type === 'open') {
        if (this.opening || !input.session || !input.team || !input.scope || !input.tab)
          throw new Error('Invalid preview scope.')
        this.opening = true
        const write: Write = (output) => {
          if (this.readyState === 1) this.emit('message', { data: JSON.stringify(output) })
        }

        void this.pool
          .attach(input, write, () => this.close())
          .then(
            (viewer) => {
              if (this.readyState === 1) this.viewer = viewer
              else viewer.close(false)
            },
            () => {
              write({
                type: 'error',
                message: 'Cannot open this preview. Check Chromium or close the other viewer.',
              })
              this.close()
            },
          )

        return
      }
      if (input.type === 'detach' || input.type === 'end') {
        this.viewer?.close(input.type === 'detach')
        this.viewer = undefined
        this.close()

        return
      }
      this.viewer?.send(input)
    } catch {
      this.close()
    }
  }
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    clearTimeout(this.idle)
    this.viewer?.close(false)
    this.emit('close', { code: 1000 })
    this.events.clear()
  }
}
