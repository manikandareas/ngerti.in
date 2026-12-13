import type {
  BrowserFrame,
  BrowserInput,
  BrowserOutput,
  BrowserPoint,
  ProjectBrowserInit,
} from '../../../src/api/project-browser.ts'
import type { Cdp } from './cli-chromium.ts'
import { PreviewTarget, browserUrl, publicAddress } from './preview-target.ts'

export { browserUrl } from './preview-target.ts'
export class ProjectPage extends PreviewTarget {
  readonly init: ProjectBrowserInit
  readonly id: number
  private token = 0
  private delegation?: string
  private writer?: (frame: BrowserOutput) => void
  private attached = false
  private chain = Promise.resolve()
  private queued = 0
  private waitingForShot = false
  private lastShot = 0
  constructor(
    init: ProjectBrowserInit,
    id: number,
    connection: Cdp,
    target: string,
    sessionId: string,
  ) {
    super(connection, target, sessionId)
    this.init = init
    this.id = id
  }
  protected navigated(url: string) {
    if (this.delegation && !this.allowed(url)) this.reclaim()
  }
  private allowed(url: string) {
    if (!this.delegation || !this.attached || this.expired) return false
    try {
      return browserUrl(url).origin === this.delegation
    } catch {
      return false
    }
  }
  get active() {
    return this.attached
  }
  get shared() {
    return !!this.delegation && this.attached && !this.expired
  }
  get delegatedOrigin() {
    return this.shared ? this.delegation : undefined
  }
  attach(write: (output: BrowserOutput) => void, restored: boolean) {
    if (this.attached || this.expired) throw new Error('This preview already has a viewer.')
    this.attached = true
    this.writer = write
    this.lastImage = undefined
    this.writer({ type: 'ready', restored })

    return ++this.token
  }
  private reclaim() {
    this.delegation = undefined
    this.writer?.({ type: 'control', agent: false })
  }
  detach() {
    this.attached = false
    this.writer = undefined
    this.delegation = undefined
    this.lastImage = undefined
    this.waitingForShot = false
    this.token++
  }
  destroy() {
    if (this.expired) return
    this.detach()
    this.closeTarget()
  }
  private async capture(): Promise<BrowserFrame> {
    const { currentIndex, entries } = await this.navigation()
    const { width, height } = this.dimensions
    const { sensitive, url, image } = await this.snap()

    if (this.shared && (sensitive || !this.allowed(url))) this.reclaim()
    const previous = this.lastImage

    this.lastImage = image
    const history = entries.slice(-32).flatMap((row) => {
      const label = publicAddress(row.url)

      return label ? [{ id: row.id, url: label }] : []
    })

    return {
      type: 'frame',
      width,
      height,
      url: publicAddress(url),
      history,
      back: currentIndex > 1,
      forward: currentIndex < entries.length - 1,
      sensitive,
      agent: this.shared,
      ...(image && previous !== image ? { image } : {}),
    }
  }
  private async operate(input: BrowserInput, token: number): Promise<BrowserOutput | undefined> {
    if (input.type === 'capture') return this.capture()
    if (input.type === 'resize') {
      await this.resize(input)

      return
    }
    if (input.type === 'handoff') {
      if (!input.agent) {
        this.reclaim()

        return
      }
      const state = await this.check()

      if (this.init.profile !== 'task' || state.private || token !== this.token)
        throw new Error('Use a Task profile on a non-private page.')
      this.delegation = browserUrl(state.url).origin

      return { type: 'control', agent: true }
    }
    if (this.shared) throw new Error('Take back control first.')
    if (input.type === 'navigate') {
      const url = browserUrl(input.url).href
      const result = await this.send<{ errorText?: string }>('Page.navigate', { url })

      if (result.errorText) throw new Error('Could not load this address.')

      return
    }
    if (input.type === 'reload') {
      await this.send('Page.reload')

      return
    }
    if (input.type === 'back' || input.type === 'forward' || input.type === 'history') {
      const { currentIndex, entries } = await this.navigation()
      const row =
        input.type === 'history'
          ? entries.find((row) => row.id === input.id)
          : entries[currentIndex + (input.type === 'back' ? -1 : 1)]

      if (row && publicAddress(row.url))
        await this.send('Page.navigateToHistoryEntry', { entryId: row.id })

      return
    }
    if (input.type === 'hover') {
      await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: input.x, y: input.y })

      return
    }
    if (input.type === 'scroll') {
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: input.x,
        y: input.y,
        deltaX: input.dx,
        deltaY: input.dy,
      })

      return
    }
    const state = await this.check()

    if (state.private || token !== this.token)
      throw new Error('Input is unavailable on private fields.')
    if (input.type === 'click') {
      await this.mouse(input)

      return
    }
    if (input.type === 'pick') {
      const pick = await this.selectElement(input)

      return { type: 'pick', url: publicAddress(state.url), ...pick }
    }
    if (input.type === 'find') {
      const found = await this.findText(input.query, input.previous)

      return { type: 'found', found }
    }
    if (input.type === 'text') {
      await this.send('Input.insertText', { text: input.text })

      return
    }
    if (input.type === 'key') await this.pressKey(input)
  }
  /** Bound in-flight work. A hidden or superseded viewer cannot finish queued input. */
  dispatch(input: BrowserInput, token: number) {
    if (token !== this.token || !this.attached) return
    if (input.type === 'capture') {
      if (this.waitingForShot || Date.now() - this.lastShot < 70) return
      this.waitingForShot = true
      this.lastShot = Date.now()
    }
    if (input.type === 'handoff' && !input.agent && this.shared) this.delegation = undefined
    if (this.queued > 64) throw new Error('Too many inputs')
    this.queued++
    this.chain = this.chain
      .then(async () => {
        if (token !== this.token || !this.attached) return
        const output = await this.operate(input, token)

        if (token === this.token && output) this.writer?.(output)
      })
      .catch(() => {
        if (token === this.token && input.type !== 'capture')
          this.writer?.({
            type: 'error',
            message: 'This action is unavailable. Check the page, access and input owner.',
          })
      })
      .finally(() => {
        this.queued--
        if (input.type === 'capture' && token === this.token) this.waitingForShot = false
      })
  }
  async agentAction(action: string, url?: string, point?: BrowserPoint) {
    const token = this.token
    const check = async () => {
      const state = await this.check()

      if (token !== this.token || state.private || !this.allowed(state.url))
        throw new Error('Control has returned to the user.')
    }

    await check()
    if (action === 'navigate' && url && this.allowed(url)) {
      await this.send('Page.navigate', { url: browserUrl(url).href })
    } else if (action === 'click' && point) {
      if (point.x >= this.dimensions.width || point.y >= this.dimensions.height)
        throw new Error('Outside the page.')
      await this.mouse(point)
    } else if (action === 'screenshot') {
      const shot = await this.snap()

      if (token === this.token && shot.image && this.allowed(shot.url)) return shot.image
      throw new Error('Cannot share this frame.')
    } else
      throw new Error(
        'Only screenshots, clicks and same-origin navigation are available on a shared preview.',
      )
    await check()
  }
}
