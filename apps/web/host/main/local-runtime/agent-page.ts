import { gesture } from './browser-actions.ts'
import type { BrowserCall } from './browser-stream.ts'
import { PreviewTarget, publicAddress } from './preview-target.ts'
import type { BrowserOutput } from '../../../src/api/project-browser.ts'
export abstract class AgentPage extends PreviewTarget {
  protected writer?: (frame: BrowserOutput) => void
  recording = false
  private clickedAt = 0
  private movedAt = 0
  private pendingShot?: ReturnType<AgentPage['snap']>
  protected sharedShot() {
    if (!this.pendingShot)
      this.pendingShot = this.snap(true).finally(() => {
        this.pendingShot = undefined
      })

    return this.pendingShot
  }
  async replayFrame() {
    if (this.expired || this.operator || this.protectedDocument) return
    const revision = this.documentRevision
    const generation = this.generation
    const shot = await this.sharedShot()

    if (
      this.expired ||
      this.operator ||
      revision !== this.documentRevision ||
      generation !== this.generation ||
      shot.sensitive ||
      !shot.image
    )
      return

    return {
      image: shot.image,
      pointer:
        Date.now() - this.movedAt < 1500
          ? { ...this.pointer, click: Date.now() - this.clickedAt < 300 }
          : undefined,
    }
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
    this.protectedDocument = true
    this.documentRevision++
    this.lastImage = undefined
  }
  async drive(call: BrowserCall) {
    if (this.acting || this.operator) throw new Error('Browser is busy or controlled by the user.')
    this.acting = true
    const generation = this.generation
    const check = () => {
      if (generation !== this.generation || this.operator || this.expired)
        throw new Error('Control has changed.')
    }

    try {
      const state = await this.check()

      check()
      if (state.private) throw new Error('Private page. Ask the user to take over.')
      if (call.action === 'snapshot') {
        return await this
          .inspect(`Array.from(document.querySelectorAll('a,button,input,select,textarea,[role=button],[tabindex]')).slice(0,500).flatMap(el=>{
          const r=el.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2)
          if(!r.width||!r.height||!el.contains(document.elementFromPoint(x,y)))return []
          return [{tag:el.tagName,name:(el.getAttribute('aria-label')||el.innerText||el.placeholder||'').slice(0,100),x,y}]
        }).slice(0,100)`)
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
            this.movedAt = Date.now()
            if (p.click) this.clickedAt = this.movedAt
            this.writer?.({ type: 'pointer', ...p })
          },
          check,
        )
      check()

      return 'Done'
    } finally {
      this.acting = false
    }
  }
}
