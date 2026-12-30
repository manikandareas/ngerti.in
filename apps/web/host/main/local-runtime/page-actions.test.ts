// Drives a real Chromium where the computer has one, as only it shows what a page does with input.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'

import { createCliBrowser } from './cli-browser.ts'
import { findBrowser, launchChromium } from './cli-chromium.ts'
import { ProjectBrowserPool } from './project-browser.ts'

import type { BrowserCall, BrowserStep } from './browser-stream.ts'
import type { AddressInfo } from 'node:net'

const chromium = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? findBrowser()
const ROWS = Array.from(
  { length: 150 },
  (_, i) => `<tr><td>Client ${String(i)}<td><button>Edit</button></tr>`,
)
const PAGES: Record<string, string> = {
  '/form': `<title>Form</title><h1>Order</h1><form id=f>
    <label for=n>Name</label><input id=n value="old name">
    <label for=d>Day</label><input id=d type=date>
    <label for=c>City</label><select id=c><option value="">Pick<option value=bdg>Bandung</select>
    <label><input type=checkbox id=t> Agree</label><button id=go disabled>Send</button></form><p id=m></p>
    <script>t.onchange=()=>{go.disabled=!t.checked};f.onsubmit=async e=>{e.preventDefault()
    const r=await fetch('/save',{method:'POST',body:[n.value,d.value,c.value].join()});m.textContent=await r.text()}</script>`,
  '/broken': `<title>Broken</title><button onclick="fetch('/fail?token=hidden')">Save</button>`,
  '/list': `<title>List</title><table>${ROWS.join('')}</table><p>${'word '.repeat(2000)}</p><p>The alarm rings after 17 minutes.</p>`,
  '/slow': `<title>Slow</title><nav>${'<a href=/list>Menu</a> '.repeat(40)}</nav><a href=/list>Story</a>
    <button onclick="m.textContent='Loading...';setTimeout(()=>{m.textContent='Finished'},3000)">Start</button><p id=m></p>`,
  '/links':
    '<a download href="/report">Report</a><a href="/redirect">Moved</a><a href="https://example.test/">Other</a>',
  '/hang': `<title>Hang</title><button onclick="for(;;);">Freeze</button>`,
  '/login': `<title>Login</title><input type=password><button>Secret</button>`,
}

describe('an agent on a real page', { skip: chromium ? false : 'no Chromium here' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'page-actions-'))
  const saved: string[] = []
  const server = createServer((request, response) => {
    const path = request.url?.split('?')[0] ?? ''

    if (path === '/report') {
      assert.equal(request.headers.cookie, undefined)
      const report = Buffer.from('report 雪'.repeat(50000))

      response.writeHead(200, { 'content-type': 'text/plain', 'content-length': report.length })
      response.end(report)
      return
    }
    if (path === '/redirect') {
      response.writeHead(302, { location: '/report' })
      response.end()
      return
    }
    if (path === '/save') {
      let body = ''

      request.on('data', (chunk: Buffer) => {
        body += chunk.toString()
      })
      request.on('end', () => {
        saved.push(body)
        setTimeout(() => response.end('Order saved'), 200)
      })

      return
    }
    response.statusCode = PAGES[path] ? 200 : 500
    response.setHeader('content-type', 'text/html')
    response.end(PAGES[path] ?? 'no')
  })
  const browsers: ReturnType<typeof launchChromium>[] = []
  const launch = () => {
    const browser = launchChromium(chromium!, join(dir, 'profile'))

    browsers.push(browser)

    return browser
  }
  const downloads: Buffer[] = []
  const run = createCliBrowser(launch, dir, new ProjectBrowserPool(launch), {
    async authorize(path, operation, overwrite, signal) {
      assert.equal(operation, 'Save')
      assert.equal(overwrite, false)
      signal.throwIfAborted()
      return {
        path,
        replace: false,
        validate: async () => {},
        read: async () => {
          throw new Error('No read')
        },
        save: async (body) => {
          downloads.push(Buffer.from(await new Response(body).arrayBuffer()))
        },
      }
    },
  })
  let origin = ''
  // Each open is its own conversation, as one may keep only ten tabs.
  let session = 0
  const call = async (rest: Partial<BrowserCall>) => {
    const result = await run(
      { team: 't', session: String(session), ...rest } as BrowserCall,
      new AbortController().signal,
    )
    const texts = (result.content as { text?: string }[]).flatMap(({ text }) => text ?? [])

    return { texts, last: texts.at(-1)!, failed: result.isError === true, content: result.content }
  }
  const open = async (path: string) => {
    session++
    const { texts, last } = await call({ action: 'open', url: origin + path })

    return { tab: (JSON.parse(texts[0]!) as { tab: number }).tab, page: last }
  }
  const act = (tab: number, ...steps: BrowserStep[]) => call({ action: 'act', tab, steps })
  const ref = (page: string, control: string) => {
    const line = page.split('\n').find((l) => l.includes(control))

    assert.ok(line, `${control} in:\n${page}`)

    return line.replace(/^[~+] /, '').split(' ')[0]!
  }

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
  })
  after(async () => {
    for (const browser of browsers) browser.write.write('{"id":0,"method":"Browser.close"}\0')
    await Promise.all(browsers.map((browser) => browser.exited))
    server.closeAllConnections()
    server.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })

  test('only a selected same-origin link can deliver a file through the transfer policy', async () => {
    const { tab } = await open('/links')
    const save = (selector: string) => call({ tab, action: 'download', selector })

    await call({ tab, action: 'eval', script: 'document.cookie="disposable=1"' })
    for (const selector of ['a', 'a[href="/redirect"]', 'a[href^="https"]'])
      assert.equal((await save(selector)).failed, true)
    assert.equal(downloads.length, 0)
    const result = await save('a[download]')
    assert.equal(result.failed, false)
    assert.match(result.last, /browser-[0-9a-f-]{36}\.txt/)
    assert.deepEqual(downloads, [Buffer.from('report 雪'.repeat(50000))])
  })

  test('one act fills and sends a form, replacing what was there, and says what changed', async () => {
    const { tab, page } = await open('/form')

    assert.match(page, /e\d+ textbox "Name" ="old name"/)
    assert.match(page, /button "Send" disabled/)
    const { last, failed } = await act(
      tab,
      { do: 'type', ref: ref(page, '"Name"'), value: 'Budi' },
      { do: 'type', ref: ref(page, '"Day"'), value: '2027-01-31' },
      { do: 'select', ref: ref(page, '"City"'), value: 'Bandung' },
      { do: 'click', ref: ref(page, '"Agree"') },
      { do: 'click', ref: ref(page, '"Send"') },
    )

    assert.equal(failed, false, last)
    assert.equal(saved.at(-1), 'Budi,2027-01-31,bdg')
    assert.match(last, /^ok\n/)
    assert.match(last, /~ e\d+ textbox "Name" ="Budi"/)
    assert.match(last, /new text: .*Order saved/)
    assert.doesNotMatch(last, /old name/)
  })

  test('single actions take a ref, and type no longer drops its target', async () => {
    const { tab, page } = await open('/form')

    await call({ action: 'type', tab, selector: ref(page, '"Name"'), value: 'Sari' })
    await call({ action: 'select', tab, selector: ref(page, '"City"'), value: 'bdg' })
    const { last } = await call({ action: 'eval', tab, script: 'n.value+c.value' })

    assert.equal(last, 'Saribdg')
    await assert.rejects(
      call({ action: 'type', tab, selector: '#missing', value: 'x' }),
      /not on the page/,
    )
  })

  test('a disabled or covered control fails and the steps after it do not run', async () => {
    const { tab, page } = await open('/form')
    const count = saved.length
    const { last, failed } = await act(
      tab,
      { do: 'click', ref: ref(page, '"Send"') },
      { do: 'type', ref: ref(page, '"Name"'), value: 'never' },
    )

    assert.equal(failed, true)
    assert.match(last, /^step 1 \(click e\d+\) failed: disabled\nno visible change/)
    assert.equal(saved.length, count)
  })

  test('an older tab answers input as fast as the newest one', async () => {
    const { tab, page } = await open('/form')

    await call({ action: 'open', url: `${origin}/form` })
    const began = performance.now()

    await act(tab, { do: 'click', ref: ref(page, '"Agree"') }, { do: 'scroll', value: '50' })
    // Chromium held each input to such a tab back for five seconds.
    assert.ok(performance.now() - began < 4500)
  })

  test('a failed request is reported without its query, and ends a wait early', async () => {
    const { tab, page } = await open('/broken')
    const began = performance.now()
    const { last } = await act(
      tab,
      { do: 'click', ref: ref(page, '"Save"') },
      { do: 'wait', value: 'Saved' },
    )

    assert.match(last, /did not appear\nno visible change\n! HTTP 500 from http:\S+\/fail$/)
    assert.ok(performance.now() - began < 3000)
  })

  test('a long list says it is cut, and a query finds a row or a passage', async () => {
    const { tab, page } = await open('/list')

    assert.match(page, /\+100 more controls/)
    const { last } = await call({
      action: 'snapshot',
      tab,
      query: 'edit client 137',
    })

    assert.match(last, /e\d+ button "Edit" in "Client 137 Edit"/)
    const read = await call({ action: 'read', tab, query: 'alarm minutes' })

    assert.match(read.last, /17 minutes/)
    assert.ok(read.last.length < 1000)
  })

  test('a wait outlasts a loading message, and content links outrank the menu', async () => {
    const { tab, page } = await open('/slow')

    assert.match(page, /link "Story"/)
    const { last } = await act(
      tab,
      { do: 'click', ref: ref(page, '"Start"') },
      { do: 'wait', value: 'Finished' },
    )

    assert.equal(last, 'ok\nnew text: Finished')
    const next = await act(
      tab,
      { do: 'click', ref: ref(page, '"Story"') },
      { do: 'wait', value: 'Client 149' },
      { do: 'click', ref: ref(page, '"Start"') },
    )

    assert.match(next.last, /^The page changed: stopped before step 3/)
  })

  test('refs from the last document never name a control of the next one', async () => {
    const { tab, page } = await open('/form')
    const next = await call({ action: 'navigate', tab, url: `${origin}/broken` })

    assert.notEqual(ref(next.last, '"Save"'), ref(page, '"Name"'))
    await assert.rejects(act(tab, { do: 'click', ref: ref(page, '"Name"') }), /not on the page/)
  })

  test('a private page is opened but never described', async () => {
    const { tab, page } = await open('/login')

    assert.match(page, /Private page/)
    assert.doesNotMatch(page, /Secret/)
    await assert.rejects(call({ action: 'read', tab }), /Private page/)
  })

  test('a page that once took saved details keeps field values out of later snapshots', async () => {
    const { tab } = await open('/form')

    await call({ action: 'eval', tab, script: '1', privateFill: true })
    const { last } = await call({ action: 'navigate', tab, url: `${origin}/form` })

    assert.match(last, /textbox "Name" ="…"/)
    assert.doesNotMatch(last, /old name/)
  })

  test('a recording still keeps response bodies', async () => {
    const { tab } = await open('/form')

    await call({ action: 'record_start', tab })
    await call({ action: 'eval', tab, script: `fetch('/broken').then(r=>r.text())` })
    const { last } = await call({ action: 'record_stop', tab })

    assert.match(readFileSync((JSON.parse(last) as { file: string }).file, 'utf8'), /Broken/)
  })

  test('a screenshot can be of one control', async () => {
    const { tab, page } = await open('/list')
    const size = async (selector?: string) => {
      const { content } = await call({ action: 'screenshot', tab, selector })

      return (content[0] as { data: string }).data.length
    }

    assert.ok((await size(ref(page, 'Client 40'))) < (await size()) / 5)
  })

  test('a frozen page gives the tab back within the time limit', async () => {
    const { tab, page } = await open('/hang')

    await assert.rejects(
      act(tab, { do: 'click', ref: ref(page, '"Freeze"') }),
      /did not answer in time/,
    )
    await call({ action: 'close', tab })
  })
})
