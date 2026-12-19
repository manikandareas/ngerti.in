import { gesture, type Pointer } from './browser-actions.ts'
import type { BrowserCall } from './browser-stream.ts'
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
  async drive(call: BrowserCall) {
    if (this.acting || this.operator) throw new Error('Browser is busy or controlled by the user.')
    this.acting = true
    const generation = this.generation
    const revision = this.documentRevision
    const check = () => {
      if (generation !== this.generation || this.operator || this.expired)
        throw new Error('Control has changed.')
    }

    try {
      const state = await this.check()

      check()
      if (state.private || this.protectedDocument)
        throw new Error('Private page. Ask the user to take over.')
      if (call.action === 'snapshot') {
        return await this.inspect(`(()=>{
          const refs=globalThis.ngertiinRefs=new Map()
          const items=[]
          for(const el of document.querySelectorAll('a,button,input,select,textarea,[role],[tabindex]')){
            const r=el.getBoundingClientRect()
            if(!r.width||!r.height||el.closest('[aria-hidden="true"],[inert]'))continue
            const x=Math.round(r.left+r.width/2), y=Math.round(r.top+r.height/2)
            const ref='aria-ref='+${JSON.stringify(crypto.randomUUID())}+'-'+items.length
            refs.set(ref,el)
            const labelled=(el.getAttribute('aria-labelledby')||'').split(/\\s+/).map(id=>document.getElementById(id)?.innerText).join(' ').trim()
            const name=(el.getAttribute('aria-label')||labelled||el.labels?.[0]?.innerText||el.innerText||el.placeholder||el.title||'').slice(0,100)
            items.push({ref,tag:el.tagName,role:el.getAttribute('role'),name,...(el.contains(document.elementFromPoint(x,y))?{x,y}:{offscreen:true})})
            if(items.length===100)break
          }
          return items
        })()`)
      }
      if (
        call.selector &&
        ['click', 'double_click', 'move', 'hover', 'drag', 'scroll'].includes(call.action)
      ) {
        const selector = JSON.stringify(call.selector)
        const point = await this.inspect<{ x: number; y: number } | null>(`(()=>{
          const s=${selector}
          const el=s.startsWith('aria-ref=')?globalThis.ngertiinRefs?.get(s):document.querySelector(s)
          if(!el?.isConnected)return null
          el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
          const r=el.getBoundingClientRect()
          const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2)
          const y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2)
          if(!el.contains(document.elementFromPoint(x,y)))return null
          globalThis.ngertiinTarget=el
          return {x,y}
        })()`)
        check()
        if (!point) throw new Error('Target unavailable. Refresh the snapshot.')
        call = { ...call, point }
      }
      if (call.action === 'wait') {
        for (let i = 0; i < 40; i++) {
          check()
          if (
            await this.inspect(
              `!!document.querySelector(${JSON.stringify(call.selector)})?.getClientRects().length`,
            )
          )
            return 'Visible'
          await new Promise((resolve) => setTimeout(resolve, 125))
        }
        throw new Error('Element not visible.')
      }
      if (call.action === 'select') {
        return await this.inspect(
          `(()=>{const el=document.querySelector(${JSON.stringify(call.selector)});if(!(el instanceof HTMLSelectElement)||el.disabled)return false;el.value=${JSON.stringify(call.value)};if(el.selectedIndex<0)return false;for(const name of ['input','change'])el.dispatchEvent(new Event(name,{bubbles:true}));return true})()`,
        )
      }
      if (call.action === 'type') await this.send('Input.insertText', { text: call.value })
      else if (call.action === 'press')
        await this.pressKey({
          type: 'key',
          key: call.value ?? '',
          meta: false,
          shift: false,
          control: false,
          alt: false,
        })
      else if (call.action === 'reload') await this.send('Page.reload')
      else if (call.action === 'back' || call.action === 'forward') {
        const nav = await this.navigation()

        check()
        const row = nav.entries[nav.currentIndex + (call.action === 'back' ? -1 : 1)]

        if (!row || !publicAddress(row.url)) throw new Error('History unavailable.')
        await this.send('Page.navigateToHistoryEntry', { entryId: row.id })
      } else
        await gesture(
          call,
          this.pointer,
          this.dimensions,
          (event) => this.send('Input.dispatchMouseEvent', event),
          (p) => {
            this.pointer = { x: p.x, y: p.y }

            this.writer?.({ type: 'pointer', ...p })
            return this.replay?.cursor(p)
          },
          check,
          this.recording ? 300 : this.writer ? 160 : 0,
          async () => {
            if (
              (await this.check()).private ||
              this.protectedDocument ||
              revision !== this.documentRevision
            )
              throw new Error('Private page.')
            if (
              call.selector &&
              call.point &&
              !(await this.inspect(
                `globalThis.ngertiinTarget?.contains(document.elementFromPoint(${call.point.x},${call.point.y}))`,
              ))
            )
              throw new Error('Target moved. Refresh the snapshot.')
          },
        )
      check()

      return 'Done'
    } finally {
      this.acting = false
    }
  }
}
