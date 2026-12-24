import type { Pointer } from './browser-actions.ts'
import { NO_BODIES } from './cli-chromium.ts'
import { PreviewTarget, publicAddress } from './preview-target.ts'
import type { BrowserOutput } from '../../../src/api/project-browser.ts'
export abstract class AgentPage extends PreviewTarget {
  protected writer?: (frame: BrowserOutput) => void
  replay?: { changed: () => void; cursor: (point: Pointer) => Promise<void> }
  get recording() {
    return !!this.replay
  }
  private casting = false
  private castUrl = ''
  private latest?: string
  private pendingShot?: ReturnType<AgentPage['snap']>
  private lastWake = 0
  private castEpoch = 0
  private validating = false
  private pendingFrame?: string
  protected screencastFrame(data: string) {
    if (!this.casting || this.protectedDocument || this.expired) return
    // Backpressure: one validation in flight and one replaceable pending frame.
    this.pendingFrame = data.length <= 4 * 1024 * 1024 ? data : undefined
    if (!this.validating) void this.validateFrames()
  }
  private async validateFrames() {
    this.validating = true
    try {
      while (this.pendingFrame) {
        const image = this.pendingFrame

        this.pendingFrame = undefined
        const epoch = this.castEpoch
        const state = await this.check().catch(() => undefined)

        if (epoch !== this.castEpoch) continue
        if (!state || state.private || state.url !== this.castUrl) this.stopCast()
        else this.latest = image
        this.wakeConsumers()
      }
    } finally {
      this.validating = false
    }
  }
  protected wakeConsumers() {
    this.replay?.changed()
    if (this.writer && Date.now() - this.lastWake >= 100) {
      this.lastWake = Date.now()
      this.signalActivity()
    }
  }
  protected stopCast() {
    this.castEpoch++
    this.pendingFrame = undefined
    this.latest = undefined
    if (!this.casting) return
    this.casting = false
    if (!this.expired) void this.send('Page.stopScreencast').catch(() => {})
  }
  releaseCast() {
    if (!this.writer && !this.replay) this.stopCast()
  }
  protected sharedShot() {
    this.pendingShot ??= this.guardedShot().finally(() => {
      this.pendingShot = undefined
    })

    return this.pendingShot
  }
  private async guardedShot() {
    const revision = this.documentRevision
    const epoch = this.castEpoch
    const image = this.latest
    const state = await this.check()

    if (
      revision !== this.documentRevision ||
      this.expired ||
      this.protectedDocument ||
      state.private
    ) {
      this.stopCast()

      return { sensitive: true, url: '', image: undefined }
    }
    if (this.castUrl !== state.url) this.stopCast()
    if (this.casting && epoch === this.castEpoch && image)
      return { sensitive: false, url: state.url, image }
    if (!this.casting && (this.writer || this.replay)) {
      this.castUrl = state.url
      this.casting = true
      try {
        await this.send('Page.startScreencast', {
          format: 'jpeg',
          quality: 80,
          maxWidth: 1280,
          maxHeight: 800,
          everyNthFrame: 1,
        })
      } catch {
        this.stopCast()
      }
    }

    // Bootstrap static tabs and support hosts without screencast.
    return this.snap(true)
  }
  async replayFrame(force = false) {
    if (this.expired || this.operator || this.protectedDocument) return
    const revision = this.documentRevision
    const generation = this.generation
    const shot = await (force ? this.snap(true) : this.sharedShot())

    if (
      this.expired ||
      this.operator ||
      revision !== this.documentRevision ||
      generation !== this.generation ||
      shot.url === 'about:blank' ||
      shot.sensitive ||
      !shot.image
    )
      return

    return { image: shot.image }
  }
  protected generation = 0
  protected pointer = { x: 0, y: 0 }
  protected operator = false
  protected acting = false
  signalActivity() {
    this.writer?.({ type: 'activity' })
  }
  get userControlled() {
    return this.operator
  }
  protected protectedDocument = false
  protected documentRevision = 0
  protectDocument() {
    this.stopCast()
    this.protectedDocument = true
    this.replay?.changed()
    this.signalActivity()
    this.documentRevision++
    this.lastImage = undefined
  }

  /** The page's unfinished requests since the last action began, by id. */
  protected requests = new Map<string, string>()
  protected lastRequest = 0
  protected problems: string[] = []
  private address = ''

  /** Follows the page's requests, to know when an action settled and what failed. */
  async watch() {
    await this.send('Network.enable', NO_BODIES)
  }
  protected pageEvent(method: string, params: Record<string, unknown>) {
    const id = params.requestId as string

    if (method === 'Page.frameNavigated') {
      const frame = params.frame as { parentId?: string; url: string }

      if (!frame.parentId) this.address = frame.url
    } else if (method === 'Page.javascriptDialogOpening')
      this.problem(`dialog "${String(params.message).slice(0, 200)}" (dismissed)`)
    else if (method === 'Network.requestWillBeSent') {
      if (!['Document', 'XHR', 'Fetch', 'Script', 'Stylesheet'].includes(String(params.type)))
        return
      this.requests.set(id, publicAddress((params.request as { url: string }).url))
      this.lastRequest = performance.now()
    } else if (method === 'Network.responseReceived') {
      const { status } = params.response as { status: number }
      const url = this.requests.get(id)

      if (url && status >= 400) this.problem(`HTTP ${String(status)} from ${url}`)
    } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
      const url = this.requests.get(id)

      if (url === undefined) return
      this.requests.delete(id)
      this.lastRequest = performance.now()
      // Trackers that cannot be reached say nothing about the page.
      if (method === 'Network.loadingFailed' && !params.canceled && this.own(url))
        this.problem(`${String(params.errorText)} from ${url}`)
    }
  }
  private own(url: string) {
    const site = (address: string) => new URL(address).hostname.split('.').slice(-2).join('.')

    return URL.canParse(this.address) && URL.canParse(url) && site(url) === site(this.address)
  }
  private problem(text: string) {
    if (this.problems.length < 8 && !this.problems.includes(text)) this.problems.push(text)
  }
}
