import { view } from './look.mjs'
import fs from 'node:fs'
const { page, chrome, goto } = await view()
const pieces = {}
try {
  for (let s of ['brief', 'assign', 'export', 'edit', 'results']) {
    await goto(s, s === 'edit' ? 1260 : 932)
    const section = await page.evaluate((s) => {
      const q = (sel, root = document) => root.querySelector(sel)
      function duplicate(el) {
        let n = el.cloneNode(true)
        let panels = [...el.querySelectorAll('canvas')]
        for (let [i, can] of Array.from(n.querySelectorAll('canvas')).entries()) {
          if (can.hasAttribute('role')) continue
          let img = new Image()
          img.src = panels[i].toDataURL()
          img.className = can.className
          img.style.cssText = can.style.cssText
          img.style.imageRendering = 'pixelated'
          img.style.objectFit = 'contain'
          can.replaceWith(img)
        }
        for (let el of n.querySelectorAll('input')) el.setAttribute('value', el.value)
        for (let el of n.querySelectorAll('a')) el.removeAttribute('href')
        n.querySelectorAll('img[src^="/"],img[src^="http"],img[src^="blob:"]').forEach((i) =>
          i.remove(),
        )
        n.querySelectorAll('button').forEach((b) => b.setAttribute('tabindex', '-1'))
        return n
      }
      if (s === 'brief') {
        const composer = duplicate(q('.bc-container'))
        const comp = q('.atlas-composer', composer)
        comp.contentEditable = 'false'
        comp.style.minHeight = q('.atlas-composer').getBoundingClientRect().height + 'px'
        const meter = q('[role=progressbar]', composer)
        const remaining = document.createElement('span')
        remaining.textContent = meter.getAttribute('aria-valuenow') + '% left'
        remaining.className = 'quota-copy'
        meter.after(remaining)
        const north = duplicate(q('.north'))
        const all = { composer: composer.outerHTML, chip: q('#milo', composer).outerHTML }
        for (let el of north.children) all[el.id] = el.innerHTML
        return all
      }
      if (s === 'assign' || s === 'results') {
        const group = q('.chat-redesign-timeline')
        const dup = duplicate(group)
        const rows = [...dup.firstElementChild.children]
        for (let [i, el] of rows.entries()) {
          if ((s === 'assign' && i === 0) || (s === 'results' && i < 3)) {
            el.remove()
            continue
          }
          for (const stamp of el.querySelectorAll('.text-center'))
            if (stamp.textContent.startsWith('Today')) stamp.remove()
          el.dataset.row = String(i)
        }
        let video = q('video', dup)
        if (video) {
          const viewport = document.createElement('span')
          viewport.id = 'playback'
          viewport.className = video.className
          video.replaceWith(viewport)
        }
        return { [s]: dup.outerHTML }
      }
      if (s === 'export') {
        const host = duplicate(q('.agent-preview-host aside'))
        let cv = q('canvas', host)
        const mount = document.createElement('div')
        mount.id = 'content'
        cv.nextElementSibling.id = 'pointer'
        cv.replaceWith(mount)
        return { browser: host.outerHTML }
      }
      if (s === 'edit') {
        const desk = duplicate(q('.workspace-desk'))
        const d = q('diffs-container').shadowRoot
        const css = d.adoptedStyleSheets
          .map((sheet) => Array.from(sheet.cssRules, (r) => r.cssText).join('\n'))
          .join('\n')
        for (let el of desk.querySelectorAll('.bc-container')) el.parentNode.style.display = 'none'
        return { editor: desk.outerHTML, diff: '<style>' + css + '</style>' + d.innerHTML }
      }
    }, s)
    Object.assign(pieces, section)
  }
  console.log(Object.fromEntries(Object.entries(pieces).map(([k, v]) => [k, v.length])))
  fs.writeFileSync('../../build/we-final/snapshot/dom.json', JSON.stringify(pieces))
} finally {
  await chrome.close()
}
