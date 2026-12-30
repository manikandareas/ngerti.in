import type {
  BrowserInput,
  BrowserPoint,
  BrowserRegion,
  BrowserSize,
} from '../../../src/api/project-browser.ts'
import type { Cdp } from './cli-chromium.ts'

/** Only the host can address a debugging target. The application receives pixels and typed UI events. */
export function browserUrl(input: string) {
  const url = new URL(input)

  if (
    input.length > 4096 ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('Use an HTTP or HTTPS address without credentials.')

  return url
}
export function publicAddress(input: string) {
  try {
    const url = browserUrl(input)

    return url.origin + url.pathname.slice(0, 1024)
  } catch {
    return ''
  }
}

const keys: Record<string, number> = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Escape: 27,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Delete: 46,
}

type Navigation = { currentIndex: number; entries: { id: number; url: string }[] }
type Pick = { region: BrowserRegion; tag: string }
type PageCheck = { private: boolean; url: string }

export abstract class PreviewTarget {
  readonly target: string
  private connection: Cdp
  private sessionId: string
  protected dimensions: BrowserSize = { width: 1100, height: 720, dark: false, mobile: false }
  protected lastImage?: string
  private context?: number
  private frame?: string
  protected expired = false
  constructor(connection: Cdp, target: string, sessionId: string) {
    this.target = target
    this.connection = connection
    this.sessionId = sessionId
  }
  protected screencastFrame(_data: string) {}
  protected pageEvent(_method: string, _params: Record<string, unknown>) {}
  protected abstract navigated(url: string): void
  protected send<T = void>(method: string, params: object = {}) {
    if (this.expired) throw new Error('Preview closed.')

    return this.connection.send<T>(method, params, this.sessionId)
  }
  async start() {
    await this.send('Page.enable')
    await this.resize(this.dimensions)
    this.connection.listeners.add(this.onNavigation)
  }
  private onNavigation = (method: string, params: Record<string, unknown>, session?: string) => {
    if (this.expired || session !== this.sessionId) return
    if (method === 'Page.screencastFrame') {
      void this.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {})
      if (typeof params.data === 'string') this.screencastFrame(params.data)

      return
    }
    this.pageEvent(method, params)
    if (method === 'Page.javascriptDialogOpening')
      void this.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
    if (method !== 'Page.frameNavigated') return
    const frame = params.frame as { parentId?: string; id: string; url: string }

    if (frame.parentId) return
    this.frame = frame.id
    this.context = undefined
    this.navigated(frame.url)
  }
  protected closeTarget() {
    if (this.expired) return
    this.expired = true
    this.connection.listeners.delete(this.onNavigation)
    void this.connection.send('Target.closeTarget', { targetId: this.target }).catch(() => {})
  }
  protected async resize(size: BrowserSize) {
    const { width, height, dark, mobile } = size

    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      mobile,
      deviceScaleFactor: 1,
    })
    await this.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }],
    })
    this.dimensions = { width, height, mobile, dark }
    this.lastImage = undefined
  }
  protected async inspect<T>(expression: string, awaitPromise = false): Promise<T> {
    let context = this.context

    if (context === undefined) {
      if (!this.frame) {
        const { frameTree } = await this.send<{ frameTree: { frame: { id: string } } }>(
          'Page.getFrameTree',
        )

        this.frame = frameTree.frame.id
      }
      const { executionContextId } = await this.send<{ executionContextId: number }>(
        'Page.createIsolatedWorld',
        { frameId: this.frame, worldName: 'ngertiin.preview' },
      )

      context = executionContextId
      this.context = context
    }
    try {
      const { result, exceptionDetails } = await this.send<{
        result: { value: T }
        exceptionDetails?: unknown
      }>('Runtime.evaluate', {
        expression,
        contextId: context,
        returnByValue: true,
        awaitPromise,
        timeout: awaitPromise ? 25000 : 1200,
      })

      if (exceptionDetails) throw new Error('Unable to inspect this page.')

      return result.value
    } catch (error) {
      this.context = undefined
      throw error
    }
  }
  protected check() {
    return this.inspect<PageCheck>(`(()=>{
   const sensitive='input[type=password],input[autocomplete*="password"],[autocomplete^="cc-"],[autocomplete="one-time-code"],[data-private]'
   const blocked=[...document.querySelectorAll(sensitive)].some(el=>el.getClientRects().length)
   const el=document.activeElement
   return {private:blocked||!!el?.closest(sensitive)||el?.tagName==='IFRAME',url:location.href}
  })()`)
  }
  protected async snap(retryNavigation = false) {
    const before = await this.check()

    if (before.private) return { sensitive: true, url: before.url }
    const { data } = await this.send<{ data: string }>('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 76,
      captureBeyondViewport: false,
    })
    const after = await this.check()

    if (retryNavigation && !after.private && before.url !== after.url)
      throw new Error('Page changed during capture.')
    if (after.private || before.url !== after.url) return { sensitive: true, url: after.url }
    if (data.length > 4 * 1024 * 1024) throw new Error('Preview too large.')

    return { sensitive: false, url: after.url, image: data }
  }
  protected navigation() {
    return this.send<Navigation>('Page.getNavigationHistory')
  }
  protected async mouse(input: BrowserPoint) {
    const { x, y } = input

    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    })
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    })
  }
  protected async selectElement(input: BrowserPoint) {
    if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) throw new Error('Invalid point.')
    const pick = await this.inspect<Pick | null>(`(()=>{
    const el=document.elementFromPoint(${JSON.stringify(input.x)},${JSON.stringify(input.y)})
    if(!el||el.closest('input,iframe,textarea,[contenteditable],[data-private]'))return null
    const {x,y,width,height}=el.getBoundingClientRect()
    return {tag:el.tagName.toLowerCase().slice(0,32),region:{x,y,width,height}}
   })()`)

    if (!pick) throw new Error('Choose a visible page element.')

    return pick
  }
  protected findText(query: string, previous: boolean) {
    return this.inspect<boolean>(
      `window.find(${JSON.stringify(query)},false,${JSON.stringify(previous)},true)`,
    )
  }
  protected async pressKey(input: Extract<BrowserInput, { type: 'key' }>) {
    const { key, control, meta, shift, alt } = input
    const code = Object.hasOwn(keys, key)
      ? keys[key]
      : key.length === 1
        ? key.toUpperCase().charCodeAt(0)
        : 0

    if (!code) return
    const modifiers = (alt ? 1 : 0) | (control ? 2 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0)
    const data = { key, windowsVirtualKeyCode: code, modifiers }

    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      ...data,
      ...(key === 'Enter' ? { text: '\r' } : {}),
      ...((control || meta) && key.toLowerCase() === 'a' ? { commands: ['SelectAll'] } : {}),
    })
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...data })
  }
}
