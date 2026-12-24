// An agent's actions on its tab: real input, then what the page answered.

import { AgentPage } from './agent-page.ts'
import { gesture } from './browser-actions.ts'
import { view } from './page-view.ts'
import { publicAddress } from './preview-target.ts'

import type { BrowserCall } from './browser-stream.ts'
import type { BrowserRegion } from '../../../src/api/project-browser.ts'

const STEP_TIMEOUT_MS = 10_000
/** Shorter than a step, so a wait reports what it saw instead of timing out. */
const WAIT_MS = 8000
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Ends a wait on a page that does not answer, which would otherwise hold the tab for good. */
async function answered<T>(work: Promise<T>, late = () => {}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const silence = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      late()
      reject(
        new Error(
          'The page did not answer in time. The action may still have happened: take a snapshot before trying again.',
        ),
      )
    }, STEP_TIMEOUT_MS)
  })

  try {
    return await Promise.race([work, silence])
  } finally {
    clearTimeout(timer)
  }
}

export abstract class PageActions extends AgentPage {
  /** The highest control ref this tab has given out, across its documents. */
  private refs = 0
  /** Once saved details were filled in here, later pages may repeat them: field values stay out. */
  private masked = false
  /** How many of the page's problems came before the current action. */
  private known = 0
  protectDocument() {
    this.masked = true
    super.protectDocument()
  }
  /** Calls the page's reader. A page that is just changing has no context yet, so it retries. */
  private async view<T>(method: string, ...args: unknown[]): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        const { value, last } = await this.inspect<{ value: T; last: number }>(
          view(this.refs, method, ...args),
        )

        this.refs = Math.max(this.refs, last)

        return value
      } catch (error) {
        if (attempt === 4) throw error
        await pause(80)
      }
    }
  }
  /** Waits until the action's requests and DOM changes die down; a page that never does is left. */
  private async settle() {
    const until = performance.now() + 2500

    await pause(60)
    while (performance.now() < until) {
      const idle = !this.requests.size && performance.now() - this.lastRequest > 100

      if (idle && (await this.view<boolean>('quiet').catch(() => false))) return
      await pause(40)
    }
  }
  /** What the agent is told of the page: all of it after a navigation, else what changed. */
  private async report(method: 'page' | 'changes' | 'read', query = '') {
    if (this.protectedDocument || (await this.check()).private)
      throw new Error('Private page. Ask the user to take over.')
    const seen = await (method === 'changes'
      ? this.view<string>('changes', this.masked)
      : method === 'page'
        ? this.view<string>('page', query, this.masked)
        : this.view<string>('read', query))
    const problems = this.problems.splice(0).map((text) => `\n! ${text}`)

    return seen + problems.join('')
  }
  /** Where one element is in the document, for a screenshot of it alone. */
  async region(selector: string) {
    const box = await this.view<BrowserRegion | null>('box', selector)

    if (!box) throw new Error('Element not visible. Take a snapshot.')

    return { ...box, scale: 1 }
  }

  /** Runs one agent call. Only one runs at a time, and the user's takeover ends it. */
  async drive(call: BrowserCall): Promise<{ text: string; failed?: true }> {
    if (this.acting || this.operator) throw new Error('Browser is busy or controlled by the user.')
    this.acting = true
    try {
      if (call.action === 'snapshot')
        return { text: await answered(this.report('page', call.query)) }
      if (call.action === 'read') return { text: await answered(this.report('read', call.query)) }

      return await this.act(
        call.action === 'act'
          ? (call.steps ?? []).map(({ do: action, ref, value }) => ({
              ...call,
              action,
              value,
              selector: ref,
              ...(action === 'scroll' ? { dx: 0, dy: Number(value) || 600 } : {}),
              ...(action === 'scroll' && !ref ? { point: this.center } : {}),
            }))
          : [call],
      )
    } finally {
      this.acting = false
    }
  }
  private get center() {
    return { x: this.dimensions.width / 2, y: this.dimensions.height / 2 }
  }
  private async act(steps: BrowserCall[]): Promise<{ text: string; failed?: true }> {
    const generation = this.generation
    const revision = this.documentRevision
    // An abandoned step stops at its next check, so it cannot act behind the agent's back.
    let abandoned = false
    const check = () => {
      if (abandoned || generation !== this.generation || this.operator || this.expired)
        throw new Error('Control has changed.')
    }
    const until = performance.now() + 60_000
    let outcome = 'ok'
    let failed = false

    this.requests.clear()
    this.known = this.problems.length
    for (const [index, step] of steps.entries()) {
      const label = `step ${String(index + 1)} (${[step.action, step.selector].filter(Boolean).join(' ')})`
      const moved = revision !== this.documentRevision
      // Refs end with their page, but waiting for the next page's text is how a step follows a link.
      const follows = step.action === 'wait' && !step.selector

      if (index > 0 && ((moved && !follows) || performance.now() > until)) {
        outcome = `${moved ? 'The page changed' : 'Out of time'}: stopped before ${label}`
        break
      }
      try {
        const missed = await answered(this.step(step, check), () => {
          abandoned = true
        })

        check()
        if (!missed) continue
        outcome = `${label}: ${missed}`
      } catch (error) {
        if (abandoned) throw error
        check()
        if (steps.length === 1) throw error
        failed = true
        outcome = `${label} failed: ${error instanceof Error ? error.message : String(error)}`
      }
      break
    }
    await answered(this.settle())
    check()
    // The action is done even when its page may not be shown, so say both.
    const seen = await answered(
      this.report(revision === this.documentRevision ? 'changes' : 'page'),
    ).catch((error: unknown) => (error instanceof Error ? error.message : String(error)))

    check()

    return { text: `${outcome}\n${seen}`, ...(failed ? { failed } : {}) }
  }
  /** One action with real input. Returns why it stopped short when that is not a failure. */
  private async step(call: BrowserCall, check: () => void): Promise<string | undefined> {
    const revision = this.documentRevision
    const { action, selector, value = '' } = call
    const ok = <T extends { error?: string }>(result: T) => {
      if (result.error) throw new Error(result.error)

      return result
    }

    if ((await this.check()).private || this.protectedDocument)
      throw new Error('Private page. Ask the user to take over.')
    check()
    if (action === 'wait') return this.wait(call, check)
    if (action === 'select') ok(await this.view<{ error?: string }>('choose', selector, value))
    else if (action === 'press') {
      if (selector) ok(await this.view<{ error?: string }>('focus', selector))
      check()
      await this.key(value)
    } else if (action === 'reload') await this.send('Page.reload')
    else if (action === 'back' || action === 'forward') {
      const nav = await this.navigation()

      check()
      const row = nav.entries[nav.currentIndex + (action === 'back' ? -1 : 1)]

      if (!row || !publicAddress(row.url)) throw new Error('History unavailable.')
      await this.send('Page.navigateToHistoryEntry', { entryId: row.id })
    } else if (action === 'type') {
      if (selector) {
        await this.point({ ...call, action: 'click' }, revision, check)
        const field = ok(
          await this.view<{ error?: string; done?: true; old?: string }>('edit', selector, value),
        )

        check()
        if (field.done) return
        if (value) await this.send('Input.insertText', { text: value })
        else await this.key('Backspace')
        if (!(await this.view<boolean>('typed', selector, value, field.old)))
          throw new Error('the field did not take the text')

        return
      }
      await this.send('Input.insertText', { text: value })
    } else await this.point(call, revision, check)
    if (!['type', 'move', 'hover', 'scroll'].includes(action)) await this.settle()
  }
  private key(key: string) {
    return this.pressKey({
      type: 'key',
      key,
      meta: false,
      shift: false,
      control: false,
      alt: false,
    })
  }
  /** Waits for a CSS selector to show, or for a step's text; gives up once the page has answered otherwise. */
  private async wait(call: BrowserCall, check: () => void): Promise<string | undefined> {
    const { selector, value = '' } = call
    const began = performance.now()

    while (performance.now() - began < WAIT_MS) {
      check()
      const { seen, changed, still } = await this.view<{
        seen: boolean
        changed: boolean
        still: number
      }>('awaited', selector, value)

      if (seen) return
      if (this.problems.length > this.known) break
      if (changed && !this.requests.size && Math.min(still, performance.now() - began) > 1500) break
      await pause(150)
    }

    return `${selector ?? JSON.stringify(value.slice(0, 80))} did not appear`
  }
  private async point(call: BrowserCall, revision: number, check: () => void) {
    const { selector } = call
    let target = call.point

    if (selector) {
      const aim = await this.view<{ x: number; y: number; error?: string }>(
        'aim',
        selector,
        ['click', 'double_click', 'drag'].includes(call.action),
      )

      check()
      if (aim.error) throw new Error(aim.error)
      target = { x: aim.x, y: aim.y }
    }
    await gesture(
      { ...call, point: target },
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
        if (selector && target && !(await this.view<boolean>('aimed', target.x, target.y)))
          throw new Error('Target moved. Take a snapshot.')
      },
    )
  }
}
