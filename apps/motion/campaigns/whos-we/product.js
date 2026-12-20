// The markup and CSS below come from an isolated build of the actual app views.
// A separate tree keeps the site's theme from changing the demo's Paper theme.
const film = document.querySelector('.film'),
  host = film.querySelector('.product'),
  shade = host.attachShadow({ mode: 'open' })
let docRoot = document.createElement('html'),
  body = document.createElement('body'),
  skin = document.createElement('style')
docRoot.className = 'web-shell light'
skin.textContent = sheetCSS
shade.append(skin, docRoot)
docRoot.append(body)
const parts = {},
  select = (sel, base = body) => base.querySelector(sel),
  frameTop = film.querySelector('.front').getContext('2d')
function add(n, w, h, content, cls = '') {
  const el = document.createElement('div')
  el.className = 'mount ' + cls
  el.dataset.view = n
  el.style.width = w + 'px'
  el.style.height = h + 'px'
  el.innerHTML = content
  body.append(el)
  parts[n] = el
  return el
}
const form = add('signup', 356, 604, uiTree['north-entry'] + uiTree['north-success'], 'north')
const inputFace = form.children[0],
  joinedFace = form.children[1],
  notice = select('.notice', inputFace)
const checks = add('checks', 365, 310, uiTree['north-checks'], 'north')
const composerView = add('composer', 528, 149, uiTree.composer)
const phrase = select('#intent'),
  fullText = phrase.textContent
const assignView = add('delegations', 604, 248, uiTree.assign)
const rows = Array.from(assignView.querySelectorAll('[data-row]'))
const browserView = add(
  'agent-browser',
  552,
  383,
  '<div class="agentline"><i>' +
    uiTree.starters +
    '</i>Pip <span>Using Agent Browser</span></div>' +
    uiTree.browser,
)
const content = select('#content'),
  pointer = select('#pointer')
content.className = 'north'
const browserStates = ['open', 'filter', 'export'].map((k) => {
  const panel = document.createElement('div')
  panel.innerHTML = uiTree['north-' + k]
  panel.className = 'state'
  content.append(panel)
  return panel
})
const reportView = add('results', 604, 453, uiTree.results)
const playback = select('#playback'),
  playIcon = playback.nextElementSibling
playback.innerHTML =
  '<span class="preview north">' + uiTree['north-success'] + uiTree['north-checks'] + '</span>'
const reportText = select('[data-post-id="mobile-signup-result"]', reportView)
const reviewLine = Array.from(reportText.querySelectorAll('p')).find((el) =>
  el.textContent.includes('on hold'),
)
if (reviewLine)
  reviewLine.innerHTML = reviewLine.innerHTML.replace(
    'The email is still on hold.',
    '<span id="hold">The email is still on hold.</span>',
  )
const draft = add(
  'draft',
  469,
  138,
  '<div class="draft-body"><div class="draft-title"><b>Nori</b><span>DRAFT</span></div>' +
    select('blockquote', reportView).outerHTML +
    '</div>',
)
const title = select('[data-streamdown="strong"]', draft),
  subject = title.textContent
const intro = title.parentElement.lastChild,
  lead = intro.textContent
const editor = add('task', 972, 715, uiTree.editor)
const codeTree = select('diffs-container', editor).attachShadow({ mode: 'open' })
codeTree.innerHTML = uiTree.diff
const under = document.createElement('div')
under.className = 'runway'
editor.append(under)
const dataScreens = Object.values(parts)
function resizeScenes() {
  host.style.transform = 'scale(' + film.getBoundingClientRect().width / 384 + ')'
}
new ResizeObserver(resizeScenes).observe(film)
resizeScenes()
const mounted = new Set()
function putView(el, x, y, k, o = 1) {
  if (k <= 0.0001 || o <= 0.001) return
  mounted.add(el)
  el.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')'
  el.style.opacity = clamp(o)
  el.style.visibility = 'visible'
}
function front(f) {
  const prev = c
  c = frameTop
  c.save()
  f()
  c.restore()
  c = prev
}
function laptopScreen() {
  const tr = c.getTransform()
  const left = (tr.e - 67 * tr.a) / 5,
    top = (tr.f - 86 * tr.d) / 5,
    unit = tr.a / 5
  if (T < 32) {
    showPrompt(T, true)
    const a = m(T, 11.09, 11.5),
      k = mix(0.23 * unit, 0.641, a)
    putView(
      composerView,
      mix(left + 6 * unit, 192 - 264 * k, a),
      mix(top + 25 * unit, 108 - 74 * k, a),
      k,
    )
  } else {
    const p = reportPose(T)
    const a = m(T, 34.78, 35.245)
    putView(
      reportView,
      mix(p.x, left + 13 * unit, a),
      mix(p.y, top + unit, a),
      mix(p.z, unit * 0.182, a),
    )
    if (reviewLine) select('#hold').style.backgroundSize = '100% 2px'
    playback.style.background = '#f4f9f7'
    playIcon.style.opacity = 1
  }
}
function showPrompt(t, small = false) {
  const type = small ? 0 : at(t, 11.76, 13.22)
  phrase.textContent = small ? '' : fullText.slice(0, Math.ceil(type * fullText.length))
  phrase.classList.toggle('cursor', !small && t < 13.62)
  const z = select('[aria-label="Send"]', composerView)
  if (z) z.style.scale = 1 - 0.15 * Math.exp(-(((t - 13.95) / 0.06) ** 2))
}
function write(t) {
  const s = 0.641 + 0.019 * e(t, 11.5, 13.35)
  let v = m(t, 13.92, 14.23)
  showPrompt(t)
  putView(composerView, 192 - (528 * s) / 2, 108 - 74 * s - 171 * v, s, 1 - v)
}
function dispatch(t) {
  let a = e(t, 14.04, 14.38),
    k = 0.584 + 0.037 * m(t, 14.1, 15.38)
  putView(
    assignView,
    192 - 302 * k,
    37 + 118 * (1 - a) - 9 * m(t, 14, 15.17),
    k,
    a * (1 - m(t, 15.6, 15.99)),
  )
  for (let [j, row] of rows.entries()) {
    const q = j === 0 ? 14.01 : 14.4 + (j - 1) * 0.35,
      v = e(t, q, q + 0.28)
    row.style.opacity = v
    row.style.transform = 'translateY(' + 13 * (1 - v) + 'px)'
  }
  if (t > 15.23)
    front(() => {
      let a = m(t, 15.23, 15.99)
      let x = mix(13, 175, a),
        y = 72 + 17 * S(pi * a) + a * 32
      box(x, y, 5 + 6 * a, 5 + 6 * a, orange)
      for (let j = 1; j < 9; j++)
        box(x - j * 4, y + 3 + S(j * 0.41) * 3, 3 - j * 0.3, 3 - j * 0.3, gold)
    })
}
function browserScene(t) {
  let u = m(t, 18.64, 19.02),
    a = 1 - m(t, 21.25, 21.58),
    z = 0.541 + 0.19 * (1 - u) - 0.035 * (1 - a)
  putView(browserView, 192 - 276 * z, 5 - (1 - u) * 44 + (1 - a) * 14, z, u * a)
  let j = t < 19.61 ? 0 : t < 20.73 ? 1 : 2
  for (let [i, el] of browserStates.entries()) el.style.visibility = i === j ? 'inherit' : 'hidden'
  let px = mix(mix(280, 27, m(t, 19.08, 19.6)), 474, m(t, 20, 20.71)),
    py = mix(mix(142, 165, m(t, 19.08, 19.6)), 63, m(t, 20, 20.71))
  pointer.style.transform = 'translate(' + px + 'px,' + py + 'px)'
  if (t > 19.6 && t < 21.22)
    front(() => {
      ring(57, 113, t - 19.61, orange)
      ring(299, 58, t - 20.73, '#169b78')
      for (let j = 0; j < 18; j++) {
        let u = at(t, 19.65 + j * 0.038, 20.11 + j * 0.038)
        if (u <= 0 || u >= 1) continue
        let x = 174 + u * 112 + S(j * 9) * 16,
          y = 80 - 37 * S(u * pi) - u * 7
        box(x, y, 4 * (1 - u) + 1, 4 * (1 - u) + 1, '#ff893a')
      }
    })
}
function showDraft(t) {
  let u = e(t, 21.51, 21.98),
    y = m(t, 23.09, 23.82)
  title.textContent = subject.slice(0, Math.ceil(subject.length * at(t, 21.86, 22.78)))
  intro.textContent = lead.slice(0, Math.ceil(lead.length * at(t, 22.43, 22.91)))
  title.classList.toggle('cursor', t < 22.8)
  let z = 0.64 * (0.89 + 0.11 * u)
  putView(draft, 192 - 234.5 * z + 168 * y, 106 + 19 * (1 - u), z, u * (1 - y))
}
function showCode(t) {
  const slide = m(t, 23.09, 23.82),
    pan = m(t, 24.26, 25.27),
    end = m(t, 26.31, 26.98)
  const z = mix(0.483, 0.744, pan)
  const x = mix(-4, -343, pan) - 26 * (1 - slide) - 66 * end,
    y = mix(6, 2, pan)
  const extent = 54 + 168 * slide + 230 * m(t, 23.52, 23.94)
  editor.style.clipPath =
    t < 24 ? 'inset(0 ' + Math.max(0, 972 - (extent - x) / z) + 'px 0 0)' : 'none'
  putView(editor, x, y, z, m(t, 23.1, 23.45) * (1 - end))
  let u = e(t, 25.19, 25.86)
  under.style.width = 228 * u + 355 * m(t, 25.85, 26.57) + 'px'
  under.style.opacity = u
  const reveal = at(t, 24.37, 25.24)
  select('diffs-container', editor).style.clipPath = 'inset(0 0 ' + (1 - reveal) * 75 + '% 0)'
}
function reportPose(t) {
  let u = m(t, 32.5, 33.47),
    v = m(t, 34.17, 34.78)
  const z = mix(384 / 415, 0.442, u) + 0.083 * v,
    dx = mix(0, 71, u) - 25 * v,
    dy = mix(0, 98, u) + 19 * v
  return { x: dx - 36 * z, y: dy - 203 * z, z }
}
function report(t) {
  const { x, y, z } = reportPose(t)
  putView(reportView, x, y, z)
  playIcon.style.opacity = m(t, 33.29, 33.68)
  playback.style.background = '#f0f7f5'
  if (reviewLine) select('#hold').style.backgroundSize = 100 * m(t, 33.48, 33.95) + '% 2px'
}
