// One request in eight worlds. Each world has its own type, camera and way in.
// An orange dot travels through all of them: caret, fruit, light, full stop, and finally Bao.
const ink = '#172436'
const stage = document.querySelector('#stage')
const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out', duration: 0.3 } })
const px = (n) => n + 'px'

function add(parent, css = {}, cls = '', html = '') {
  const el = document.createElement('div')
  el.className = cls
  el.innerHTML = html
  for (const [k, v] of Object.entries(css))
    el.style[k] = typeof v === 'number' && !['opacity', 'zIndex'].includes(k) ? px(v) : v
  parent.append(el)
  return el
}
const waits = []
function img(parent, name, css) {
  const el = document.createElement('img')
  el.src = `ui/${name}.png`
  for (const [k, v] of Object.entries(css)) el.style[k] = typeof v === 'number' && k !== 'opacity' ? px(v) : v
  parent.append(el)
  waits.push(el.decode())
  return el
}
const full = { left: 0, top: 0, width: 1920, height: 1080 }
// A full-frame layer that only exists between its two cuts
function world(z, a, b, css = {}) {
  const el = add(stage, { ...full, zIndex: z, visibility: 'hidden', ...css }, 'world')
  tl.set(el, { visibility: 'visible' }, a).set(el, { visibility: 'hidden' }, b)
  return el
}

// — Everything GSAP does not tween is a function of time, run after it on every frame —
// `t` is the cut's clock. `now` is real film time, for everything that should keep its own pace: steps, lights, wind.
let now = 0
const drives = []
const drive = (a, b, fn) => drives.push((t) => t >= a && t <= b && fn(t))
const inOut = (u) => (u < 0.5 ? 2 ** (18 * u - 10) : 2 - 2 ** (8 - 18 * u)) / (2 - 2 ** -10)
const swing = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2)

// A canvas on the film's own 5 px grid
function plate(parent, z, a, b, draw, [x, y, w, h] = [0, 0, 384, 216]) {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  el.style.cssText = `position:absolute;left:${x * 5}px;top:${y * 5}px;width:${w * 5}px;height:${h * 5}px;z-index:${z};image-rendering:pixelated`
  parent.append(el)
  const ctx = el.getContext('2d')
  drive(a, b, (t) => {
    const keep = c
    c = ctx
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, w, h)
    draw(t)
    c = keep
  })
  return el
}
const faces = {}
function bot(name, move, x, y, s = 1, late = 0) {
  const frames = bots[name][move],
    i = F(mod((now + late) * (move === 'work' ? 15 : 25), frames.length)),
    id = name + move + i
  if (!faces[id])
    faces[id] = bitmap(32, 32, () => {
      const [colors, cells] = frames[i]
      ;[...cells].forEach((v, n) => v !== '.' && box(n % 32, F(n / 32), 1, 1, colors[parseInt(v, 36)]))
    })
  c.imageSmoothingEnabled = false
  c.drawImage(faces[id], R(x) - 16 * s, R(y) - 28 * s, 32 * s, 32 * s)
}

// A camera over a flat scene. Each stop frames the point [fx, fy] at [sx, sy], and cuts there in d seconds.
function camera(el, a, b, stops) {
  el.style.transformOrigin = '0 0'
  drive(a, b, (t) => {
    let p = { sx: 960, sy: 540, r: 0, ...read(stops[0][2], t) }
    for (const [at_, d, to] of stops.slice(1)) {
      const u = inOut(at(t, at_, at_ + d)),
        q = { sx: 960, sy: 540, r: 0, ...read(to, t) }
      if (u) p = Object.fromEntries(Object.keys(q).map((k) => [k, k === 's' ? p.s ** (1 - u) * q.s ** u : mix(p[k], q[k], u)]))
    }
    el.style.transform = `translate(${p.sx}px,${p.sy}px) rotate(${p.r}deg) scale(${p.s}) translate(${-p.fx}px,${-p.fy}px)`
  })
}
// A still frame keeps moving in, very slowly, on real time
const push = (el, a, b, origin, by = 0.03) => {
  el.style.transformOrigin = origin
  drive(a, b, () => (el.style.transform = `scale(${1 + by * at(now, filmTime(a), filmTime(b))})`))
}
const read = (v, t) => (typeof v === 'function' ? v(t) : v)
function shake(el, t, n = 14) {
  tl.fromTo(el, { y: n }, { y: 0, duration: 0.4, ease: 'elastic.out(1.4,0.22)', immediateRender: false }, t)
}

// — Pointers: yours in orange, a bot's in its own color. They follow marks, wherever a camera takes them —
const arrow = ['X', 'XX', 'XoX', 'XooX', 'XoooX', 'XooooX', 'XoooooX', 'XooooooX', 'XoooooooX', 'XoooooXXXX', 'XooXooX', 'XoX XooX', 'XX  XooX', 'X    XX']
function pointer(name, color) {
  const el = add(stage, { opacity: 0, zIndex: 20 }, 'pointer'),
    path = (mark) =>
      arrow.flatMap((row, y) => [...row].map((v, x) => (v === mark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
  el.innerHTML = `<i></i><svg viewBox="0 0 10 14" shape-rendering="crispEdges"><path fill="#fff" d="${path('X')}"/><path fill="${color}" d="${path('o')}"/></svg><b style="background:${color}">${name}</b>`
  el.firstChild.style.borderColor = color
  return el
}
const you = pointer('You', '#e65a20'),
  pip = pointer('Pip', '#7a55d8')
const mark = (parent, x, y) => add(parent, { left: x, top: y, width: 0, height: 0 })
const spot = (to) => {
  if (Array.isArray(to)) return to
  const b = to.getBoundingClientRect()
  return [b.x, b.y]
}
// stops: [arrival, mark, travel time]
function follow(el, a, b, stops) {
  drive(a, b, (t) => {
    let p = spot(stops[0][1]),
      lean = 0
    for (const [t1, to, d] of stops.slice(1)) {
      const u = swing(at(t, t1 - d, t1)),
        q = spot(to),
        bow = S(u * pi) * 0.12
      if (u) {
        lean = S(u * pi) * clamp(Math.abs(q[0] - p[0]) / 900) * Math.sign(q[0] - p[0]) * 14
        p = [mix(p[0], q[0], u) + (q[1] - p[1]) * bow, mix(p[1], q[1], u) - (q[0] - p[0]) * bow]
      }
    }
    el.style.transform = `translate(${p[0]}px,${p[1]}px) rotate(${lean}deg)`
  })
}
function click(el, t) {
  tl.to(el.querySelector('svg'), { scale: 0.74, duration: 0.07, ease: 'power2.in' }, t - 0.07)
    .to(el.querySelector('svg'), { scale: 1, duration: 0.22, ease: 'back.out(3)' }, t)
    .fromTo(el.firstChild, { scale: 0.2, opacity: 1 }, { scale: 1.2, opacity: 0, duration: 0.4, ease: 'power2.out' }, t)
}
const letters_ = (s) => [...s].map((v) => `<span>${v === ' ' ? '&nbsp;' : v}</span>`).join('')

// ─────────────────────────────────────────────────────────────────────────────
// The places Bao starts and ends in: one valley, early and late, on the same pixels as the name
const places = {
  dawn: {
    sky: ['#79cdea', '#9ddcee', '#c2ebf0', '#e2f5ee', '#fbfae3'],
    sun: [318, 40, 17, ['#fffef2', '#fdf6c9']],
    cloud: '#ffffff',
    shade: '#d3edf5',
    far: '#a5dcc4',
    mid: '#7fcfa0',
    ground: ['#56b978', '#8fe39a', '#47a76a'],
    bloom: ['#ffffff', '#ffd84d'],
  },
  dusk: {
    sky: ['#ff9f8a', '#ffb78e', '#ffcf9b', '#ffe3b1', '#fff2cf'],
    sun: [208, 100, 74, ['#fffbe8', '#fff3cd', '#ffe9b8']],
    cloud: '#ffe9d2',
    shade: '#ffc7a6',
    far: '#e79bb3',
    mid: '#b57ac2',
    ground: ['#6b4aa6', '#9a78d6', '#5a3c92'],
    bloom: ['#ffd84d', '#ff9fb8'],
  },
}
const lower = 12, // Bao's own scene is centred on white; here everybody stands on the ground
  horizon = 132 + lower
function valley({ sky, sun, cloud, shade, far, mid, ground, bloom }) {
  for (let j = 0; j < 39; j++)
    for (let i = 0; i < 96; i++) {
      const deep = (j / 36) * 4.4 - 0.3 + (rand(i * 57 + j * 131) - 0.5) * 0.9
      box(i * 4, j * 4, 4, 4, sky[clamp(R(deep) / 4) * 4])
    }
  const [sx, sy, sr, rings] = sun
  rings.toReversed().forEach((color, i) => oval(sx, sy, sr + (rings.length - 1 - i) * (6 + S(now * 2) * 1.5), sr + (rings.length - 1 - i) * (6 + S(now * 2) * 1.5), color))
  for (let i = 0; i < 5; i++) {
    const x = mod(rand(i + 11) * 460 + now * (3 + i), 460) - 40,
      y = 14 + rand(i + 21) * 46,
      w = 9 + rand(i + 31) * 8
    for (const [dx, dy, k] of [[-0.9, 2, 0.6], [0, 0, 1], [1, 2, 0.7]]) oval(x + dx * w, y + dy + 2, w * k, w * k * 0.42, shade)
    for (const [dx, dy, k] of [[-0.9, 2, 0.6], [0, 0, 1], [1, 2, 0.7]]) oval(x + dx * w, y + dy, w * k, w * k * 0.42, cloud)
  }
  for (let x = 0; x < 384; x++) {
    box(x, horizon - 22 + 9 * S(x * 0.021 + 1) + 4 * S(x * 0.06), 1, 60, far)
    box(x, horizon - 12 + 6 * S(x * 0.03 + 4) + 2 * S(x * 0.09), 1, 60, mid)
    const y = horizon + R(2 * S(x * 0.024 + 0.4))
    box(x, y, 1, 90, ground[0])
    box(x, y, 1, 2, ground[1])
    const sway = R(S(now * 3 + x * 0.05))
    if (rand(x + 40) > 0.74) box(x + sway, y - 3, 1, 4, ground[0])
    if (rand(x + 700) > 0.55) box(x, y + 8 + rand(x + 3) * 40, 3, 1, ground[2])
  }
  // Bushes on the ridge, tall grass and flowers close by
  for (let i = 0; i < 9; i++) {
    const x = rand(i + 61) * 400 - 8,
      w = 7 + rand(i + 71) * 9
    for (const [dx, k] of [[-0.8, 0.7], [0.8, 0.75], [0, 1]]) oval(x + dx * w, horizon - 1, w * k, w * k * 0.8, ground[2])
    oval(x - w * 0.2, horizon - w * 0.35, w * 0.5, w * 0.26, ground[0])
  }
  for (let x = 0; x < 384; x++) {
    const y = 203 + R(4 * S(x * 0.03 + 2) + 2 * S(x * 0.08)),
      sway = R(S(now * 3 + x * 0.05) * 1.3)
    box(x, y, 1, 40, ground[2])
    box(x, y, 1, 1, ground[0])
    if (rand(x + 210) > 0.5) {
      const tall = 4 + rand(x + 220) * 7
      box(x, y - tall / 2, 1, tall / 2 + 1, ground[2])
      box(x + sway, y - tall, 1, tall / 2, ground[2])
    }
    if (rand(x + 90) > 0.93) {
      const Y = y - 9 - rand(x + 5) * 7
      box(x, Y, 1, y - Y, ground[2])
      box(x - 2 + sway, Y - 1, 5, 3, bloom[x % 2])
      box(x - 1 + sway, Y - 2, 3, 5, bloom[x % 2])
      box(x + sway, Y, 1, 1, '#ff7a2f')
    }
  }
}

// — The name, pressed from Bao's own colors. Its two i's carry leaves, and at the end they make room for a dot —
const bark = '#5a2413',
  peel = {
    font: 'Fredoka',
    weight: 700,
    track: 0.045,
    grid: 1,
    fill: ['#ffa774', '#f2581d'],
    lit: '#ffdcb8',
    foot: '#c8410f',
    outline: [[2, bark]],
    drop: [0, 4, bark],
  },
  sprig = ['......bbbb.', '....bbllgb.', '...bllgggb.', '..bllgggdb.', '..blgggddb.', '..bdgdddb..', '..bddbbb...', '..bdb......', '..bdb......'],
  tones = { b: bark, l: '#a5e65f', g: '#58b84a', d: '#2f8740' },
  tall = 50,
  spell = [...'Ngertıın'].map((ch) => ({ ch, art: pressed(ch, tall, peel) })),
  springy = gsap.parseEase('elastic.out(1.1,0.45)')
{
  const keep = c
  c = document.createElement('canvas').getContext('2d')
  setType(peel, tall, 820, 1)
  spell.forEach((v, i) => (v.x = c.measureText('Ngertıın'.slice(0, i)).width))
  c = keep
}
const point = pressed('.', 62, { ...peel, fill: ['#ffe27a', '#ffb52b'], lit: '#fff6c9', foot: '#e08a12' }),
  dotAt = 1.5
// Draws a pressed letter standing on (x, y), squashed from its foot
function standing(art, x, y, sx, sy) {
  c.save()
  c.translate(R(x + art.w / 2 - art.pad), y)
  c.scale(sx, sy)
  c.drawImage(art.art, -R(art.w / 2), -art.base, art.w, art.h)
  c.restore()
}
function nameplate(u, end) {
  const y = end ? 131 : 137,
    apart = end ? springy(at(u, dotAt - 0.04, dotAt + 0.6)) : 0,
    press = end ? S(pi * at(u, dotAt, dotAt + 0.16)) : 0
  if (u > 0.75) oval(93, y + 4, 34, 3, end ? '#4b317f' : '#3c9560')
  let leaf = 0
  spell.forEach(({ ch, art, x }, i) => {
    const v = at(u, 0.5 + i * 0.055, 1.15 + i * 0.055)
    if (!v) return
    const X = 139 + x + (i < 6 ? -7 : 11) * apart,
      k = springy(v)
    standing(art, X, y, 1.5 - 0.5 * k, k * (1 - 0.1 * press))
    if (ch !== 'ı') return
    const left = leaf++ === 0,
      grow = back(u, 1.02 + leaf * 0.08, 1.3 + leaf * 0.08),
      mid = R(X + art.w / 2 - art.pad)
    if (u < 1.02 + leaf * 0.08) return
    c.save()
    c.translate(mid + (left ? 3 : -3), y - R(tall * 0.5) - 4)
    c.scale((left ? -1 : 1) * grow, grow)
    sprig.forEach((line, j) => {
      const off = R(((8 - j) / 8) * 1.6 * S(now * 4 + leaf))
      ;[...line].forEach((ink_, q) => ink_ !== '.' && box(q - 3 + off, j - 9, 1, 1, tones[ink_]))
    })
    c.restore()
  })
  if (!end) return
  const fall = at(u, dotAt - 0.3, dotAt)
  if (fall) {
    const land = at(u, dotAt, dotAt + 0.5),
      k = land ? springy(land) : 1.25
    standing(point, 139 + spell[6].x - 5, y - 150 * (1 - fall * fall), 2 - k, k)
  }
  // The team drops in and takes a seat on the name
  for (const [who, i, a] of [['Milo', 0, 0.98], ['Nori', 2, 1.12], ['Pip', 7, 1.24]]) {
    const v = at(u, a, a + 0.24),
      { art, x } = spell[i]
    if (v) bot(who, v < 1 ? 'work' : 'hop', 139 + x + art.w / 2 - art.pad + (i < 6 ? -7 : 11) * apart, y - (i ? 26 : 37) - 130 * (1 - v * v), 1, a * 2)
  }
  fade(m(u, 1.05, 1.4) * (1 - m(u, 3.76, 3.92)), () => letters('Your AI team. One step ahead.', 192, 167 + 8 * (1 - e(u, 1.05, 1.45)), 17, '#fff3d6', 560, 'center', 'Fredoka'))
}

// ─────────────────────────────────────────────────────────────────────────────
// 0.0 Morning. A pixel lands and becomes Bao. The picture folds back into it, and the pixel becomes a caret
// The shared canvas is opaque, so Bao and the name get a clear one over the valley
document.querySelector('#art').style.display = 'none'
const art = document.createElement('canvas'),
  sign = art.getContext('2d'),
  dot_ = add(stage, { left: -30, top: -30, width: 60, height: 60, background: orange, opacity: 0, zIndex: 30 })
plate(world(2, 0, 1.6), 0, 0, 1.6, (t) => {
  valley(places.dawn)
  const reach = 340 * (1 - at(t, 1.2, 1.5) ** 2)
  if (t > 1.2)
    for (let y = 0; y < 27; y++)
      for (let x = 0; x < 48; x++) if (Math.hypot(x * 8 - 89, y * 8 - 97 - lower) + rand(x * 31 + y * 7) * 50 > reach) c.clearRect(x * 8, y * 8, 8, 8)
})
art.width = 1920
art.height = 1080
art.style.cssText = 'position:absolute;left:0;top:0;z-index:40'
stage.append(art)
tl.to(art, { scale: 0, duration: 0.2, ease: 'back.in(1.6)', transformOrigin: `465px ${505 + lower * 5}px` }, 1.36)
  .set(dot_, { x: 465, y: 505 + lower * 5, opacity: 1 }, 1.54)
  .to(dot_, { x: 300, y: 560, scaleX: 0.27, scaleY: 2.82, duration: 0.2, ease: 'back.out(1.5)' }, 1.56)
  .set(dot_, { opacity: 0 }, 1.76)

// ─────────────────────────────────────────────────────────────────────────────
// 1.7 JUST ASK — white, close enough to read one word at a time, then the whole frame
const ask = world(1, 1.1, 3.5, { background: '#fff' }),
  sheet = add(ask, { left: 0, top: 0, width: 684, height: 114 }),
  field = add(sheet, { left: 0, top: 0, width: 684, height: 114, borderRadius: 18 }, 'card'),
  request = 'We launch tomorrow. Can you get us ready?',
  typing = add(sheet, { left: 14, top: 12, width: 520, height: 34, background: '#fff' }, 'typing', '<span></span><i></i>')
img(field, 'composer', { width: 684 })
const ready_ = img(field, 'composer-typed', { position: 'absolute', left: 0, top: 0, width: 684, opacity: 0 })
tl.set(ready_, { opacity: 1 }, 1.8)
const ruler = document.createElement('canvas').getContext('2d')
ruler.font = '500 15px DM'
const typed = (t) => R(19 * at(t, 1.78, 2.3) + (request.length - 19) * at(t, 2.36, 2.78)),
  caret = (t) => 17 + ruler.measureText(request.slice(0, typed(t))).width
drive(1.1, 3.6, (t) => {
  typing.firstChild.textContent = request.slice(0, typed(t))
  typing.lastChild.style.opacity = t < 1.76 || t > 3 ? 0 : 1
  typing.lastChild.style.left = caret(t) - 13 + 'px'
})
camera(sheet, 1.1, 3.6, [
  // A slow push while the first sentence is typed across the whole frame
  [0, 0, (t) => ({ fx: 17, fy: 24, s: mix(9.4, 10.2, at(t, 1.76, 2.4)), sx: mix(292, 210, at(t, 1.76, 2.4)), sy: 560 })],
  [2.3, 0.5, { fx: 342, fy: 57, s: 1.95, sx: 1170, sy: 300, r: -2.5 }],
])
const loud = add(ask, { left: 62, top: 500, height: 560 }, 'loud mask', letters_('Just ask'))
tl.fromTo(loud.children, { yPercent: 115 }, { yPercent: 0, duration: 0.42, ease: 'expo.out', stagger: 0.022 }, 2.56)
const stop1 = add(ask, { left: 62 + loud.scrollWidth + 6, top: 862, width: 84, height: 84, background: orange, opacity: 0 })
tl.set(stop1, { opacity: 1 }, 2.66)
  .fromTo(stop1, { y: -760, scaleY: 1.6 }, { y: 0, scaleY: 1, duration: 0.24, ease: 'power3.in' }, 2.66)
  .to(stop1, { scaleY: 0.55, scaleX: 1.35, transformOrigin: '50% 100%', duration: 0.05 }, 2.9)
  .to(stop1, { scaleY: 1, scaleX: 1, duration: 0.3, ease: 'elastic.out(1.2,0.4)' }, 2.95)
const sendAt = mark(sheet, 651, 88)
tl.set(you, { opacity: 1 }, 2.62).set(you, { opacity: 0 }, 3.3)
follow(you, 2.6, 3.4, [[2.6, [2040, 900]], [3.1, sendAt, 0.42]])
click(you, 3.12)

push(ask, 2.8, 3.5, '1445px 285px')

// — Way in: the click breaks the frame into blocks —
const lime = ['#cdf36e', '#c2ec5c', '#d8f98a']
plate(stage, 15, 3.1, 3.62, (t) => {
  const [x0, y0] = [289, 57]
  for (let y = 0; y < 27; y++)
    for (let x = 0; x < 48; x++) {
      const far = Math.hypot(x * 8 + 4 - x0, y * 8 + 4 - y0) / 330,
        u = at(t, 3.13 + far * 0.24 + rand(x * 31 + y * 7) * 0.05, 3.2 + far * 0.24 + rand(x * 31 + y * 7) * 0.05)
      if (!u || t > 3.5) continue
      const n = Math.ceil(8 * u)
      box(x * 8 + (8 - n) / 2, y * 8 + (8 - n) / 2, n, n, lime[F(rand(x + y * 48) * 3)])
    }
})

// ─────────────────────────────────────────────────────────────────────────────
// 3.4 GOT IT — a loud, sunny pixel field. The lettering grows out of the ground
const tunas = {
  font: 'Fredoka',
  weight: 700,
  track: 0.045,
  grid: 1,
  fill: ['#a4e660', '#349452'],
  lit: '#dcfba4',
  foot: '#256b3a',
  outline: [[2, '#123b27']],
  drop: [0, 4, '#123b27'],
  fruit: true,
}
function grown(parent, s, x, base, size, sprout) {
  const keep = c
  c = document.createElement('canvas').getContext('2d')
  setType(tunas, size, 820, 1)
  const wide = c.measureText(s).width,
    lefts = [...s].map((_, i) => c.measureText(s.slice(0, i)).width)
  c = keep
  return [...s].flatMap((ch, i) => {
    if (ch === ' ') return []
    const p = pressed(ch, size, { ...tunas, sprout: i === sprout }),
      el = document.createElement('canvas')
    el.width = p.art.width
    el.height = p.art.height
    el.getContext('2d').drawImage(p.art, 0, 0)
    el.style.cssText = `position:absolute;image-rendering:pixelated;left:${x + (lefts[i] - wide / 2 - p.pad) * 5}px;top:${base - p.base * 5}px;width:${p.w * 5}px;height:${p.h * 5}px;transform-origin:50% ${(p.base / p.h) * 100}%`
    parent.append(el)
    return el
  })
}
// The middle of a letter's counter: the clear pixels with ink on all four sides
function hole(el) {
  const { width: w, height: h } = el,
    d = el.getContext('2d').getImageData(0, 0, w, h).data,
    on = (x, y) => d[(y * w + x) * 4 + 3] > 0,
    inside = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (on(x, y)) continue
      let sides = 0
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
        for (let X = x, Y = y; X >= 0 && Y >= 0 && X < w && Y < h; X += i, Y += j)
          if (on(X, Y)) {
            sides++
            break
          }
      if (sides === 4) inside.push([x, y])
    }
  const mid = (k) => inside.reduce((n, v) => n + v[k], 0) / inside.length
  return [parseFloat(el.style.left) + mid(0) * 5 + 2, parseFloat(el.style.top) + mid(1) * 5 + 2]
}
const got = world(2, 3.5, 4.66, { background: 'linear-gradient(#cdf36e 50%,#2f9a4d 50%)' }),
  field2 = add(got, full),
  hill = (x, a, b, k) => a + b * S(x * 0.018 + k) + b * 0.4 * S(x * 0.047 + k * 2)
plate(field2, 0, 3.4, 4.7, (t) => {
  // Rays turn around the point where the words come up
  for (let y = 0; y < 172; y += 2)
    for (let x = 0; x < 384; x += 2)
      box(x, y, 2, 2, mod(Math.atan2(y - 150, x - 192) * 12 / pi + now * 1.2, 2) < 1 ? '#cdf36e' : '#ddfb95')
  for (let x = 0; x < 384; x++) box(x, hill(x, 122, 9, 0.4), 1, 90, '#a5e05a')
  for (let x = 0; x < 384; x++) {
    const y = R(hill(x, 138, 6, 2.6))
    box(x, y, 1, 80, '#74c94f')
    box(x, y, 1, 2, '#c5f078')
  }
})
const patch = add(field2, { width: 150, height: 190, background: '#6a4df4', opacity: 0, zIndex: 1 }),
  names = grown(add(field2, { ...full, zIndex: 2 }), 'Got it.', 960, 742, 100, 4),
  eye = hole(names[1])
patch.style.left = px(eye[0] - 75)
patch.style.top = px(eye[1] - 95)
tl.fromTo(names, { scaleY: 0, scaleX: 1.5 }, { scaleY: 1, scaleX: 1, duration: 0.62, ease: 'elastic.out(1.1,0.5)', stagger: 0.045 }, 3.4)
plate(field2, 3, 3.4, 4.7, (t) => {
  // Milo gives the answer, so Milo lands on it
  const u = at(t, 3.56, 3.8)
  if (u) bot('Milo', u < 1 ? 'work' : 'hop', eye[0] / 5, 98 - 130 * (1 - u * u), 2)
  for (let x = 0; x < 384; x++) {
    const y = R(hill(x, 156, 5, 5.2)),
      sway = R(S(now * 5 + x * 0.06))
    box(x, y, 1, 70, '#2f9a4d')
    box(x, y, 1, 2, '#8be05c')
    if (rand(x) > 0.72) box(x + sway, y - 3, 1, 4, '#2f9a4d')
    if (rand(x + 500) > 0.95) {
      const v = back(t, 3.55 + rand(x) * 0.3, 3.85 + rand(x) * 0.3)
      if (t < 3.55 + rand(x) * 0.3) continue
      const Y = y - 9 * v,
        col = ['#ffffff', '#ffd84d', '#ff8fb4'][F(rand(x + 1) * 3)]
      box(x, Y, 1, 9 * v, '#1f7a3d')
      box(x - 2 + sway, Y - 1, 5, 3, col)
      box(x - 1 + sway, Y - 2, 3, 5, col)
      box(x + sway, Y, 1, 1, '#ff7a2f')
    }
    if (rand(x + 60) > 0.8) box(x, y + 8 + rand(x + 3) * 40, 3, 1, '#48b358')
  }
})
tl.to(names[1], { scaleY: 0.78, scaleX: 1.14, duration: 0.05 }, 3.79).to(names[1], { scaleY: 1, scaleX: 1, duration: 0.5, ease: 'elastic.out(1.3,0.35)' }, 3.84)
shake(field2, 3.79, 16)
// The real delegation rows, slapped on like stickers
;[
  ['pill-pip', 308.3, 70, 846, -5],
  ['pill-nori', 314, 560, 950, 2.5],
  ['pill-code', 389.7, 1010, 838, -3],
].forEach(([name, w, x, y, r], i) => {
  const el = add(field2, { left: x, top: y, width: w * 2.3, height: 30 * 2.3, borderRadius: 16, zIndex: 5 }, 'clip sticker')
  img(el, name, { width: '100%' })
  tl.fromTo(el, { scale: 2.4, opacity: 0, rotation: r * 4 }, { scale: 1, opacity: 1, rotation: r, duration: 0.2, ease: 'power3.in' }, 3.78 + i * 0.12)
})
const said = add(field2, { left: 1130, top: 74, width: 304.6 * 2.2, height: 46.3 * 2.2, borderRadius: 34, zIndex: 5 }, 'clip sticker')
img(said, 'bubble', { width: '100%' })
tl.fromTo(said, { y: 420, scale: 0.7, rotation: -8, opacity: 0 }, { y: 0, scale: 1, rotation: 4, opacity: 1, duration: 0.4, ease: 'back.out(1.6)' }, 3.44)

// — Way in: through the eye of the "o" —
tl.set(patch, { opacity: 1 }, 4.3).to(
  field2,
  { scale: 42, x: 960 - eye[0], y: 540 - eye[1], transformOrigin: `${eye[0]}px ${eye[1]}px`, rotation: -20, duration: 0.42, ease: 'expo.in' },
  4.23,
)

// ─────────────────────────────────────────────────────────────────────────────
// 4.6 HAND IT OFF — the real board as a table seen from above, with the words standing on it
const hand = world(3, 4.64, 6.66, { background: '#6a4df4' }, 'dots'),
  space = add(hand, { ...full, perspective: '2300px', perspectiveOrigin: '50% 30%' }),
  plane = add(space, { left: -46, top: 130, width: 2012, height: 940, transformStyle: 'preserve-3d' }),
  k3 = 2,
  cols = [16, 262, 508, 754]
hand.classList.add('dots')
drive(4.6, 6.7, (t) => {
  const u = 1 - (1 - at(t, 4.6, 5.3)) ** 4,
    v = at(now, filmTime(4.6), filmTime(6.7))
  plane.style.transform = `translate3d(${mix(0, 250, u) - 90 * v}px,${mix(0, 40, u) - 10 * v}px,0) scale(${mix(0.25, 0.8, u) + 0.07 * v}) rotateX(${50 * u}deg) rotateZ(${-36 * u + 13 * v}deg)`
})
const board = cols.map((x, i) => {
  const el = add(plane, { left: x * k3, top: 16 * k3, width: 236 * k3, height: 438 * k3, borderRadius: 24, boxShadow: '0 0 0 3px #8d76ff' }, 'clip')
  img(el, 'board', { position: 'absolute', left: -x * k3, top: -16 * k3, width: 1006 * k3 })
  tl.fromTo(el, { z: -500, opacity: 0 }, { z: 0, opacity: 1, duration: 0.42, ease: 'back.out(1.4)' }, 4.62 + i * 0.05)
  return el
})
// Ten copies, stacked in depth, make the words solid
;[['Hand', 30, -250], ['it off', 940, -250]].forEach(([s, x, y], n) => {
  for (let i = 0; i < 10; i++) {
    const el = add(plane, { left: x, top: y, color: i === 9 ? '#fff' : i > 6 ? '#cfc4ff' : '#3a1fb8' }, 'solid', s)
    tl.fromTo(el, { z: 900 + i * 7, opacity: 0 }, { z: i * 7, opacity: 1, duration: 0.34, ease: 'power3.in' }, 4.72 + n * 0.1)
      .fromTo(el, { z: i * 7 }, { z: i * 13, duration: 0.09, yoyo: true, repeat: 1, ease: 'power2.out', immediateRender: false }, 5.92)
  }
})
for (let i = 0; i < 8; i++) {
  const cube = add(plane, { left: 1890, top: -84, width: 78, height: 78, background: i === 7 ? '#ff8a4a' : '#c9480f' })
  tl.fromTo(cube, { z: 900 + i * 9, opacity: 0 }, { z: i * 9, opacity: 1, duration: 0.34, ease: 'power3.in' }, 4.92)
}
const jobs = [
  ['ticket', 0, 0, 125.2],
  ['ticket-next', 0, 1, 125.2],
  ['ticket-code', 1, 0, 138.6],
].map(([name, col, slot, tall], i) => {
  const at_ = { left: (cols[col] + 9) * k3, top: (60.8 + slot * 134) * k3 },
    shade = add(plane, { ...at_, width: 218 * k3, height: tall * k3, borderRadius: 24, background: '#1c0f66', filter: 'blur(14px)' }),
    el = add(plane, { ...at_, width: 218 * k3, height: tall * k3, borderRadius: 24 }, 'clip')
  img(el, name, { width: '100%' })
  tl.fromTo(el, { z: 1300, rotation: 24 - i * 20, opacity: 0 }, { z: 6, rotation: 0, opacity: 1, duration: 0.36, ease: 'power2.in' }, 4.82 + i * 0.09)
    .fromTo(shade, { opacity: 0, scale: 1.7, z: 2 }, { opacity: 0.34, scale: 1, z: 2, duration: 0.36, ease: 'power2.in' }, 4.82 + i * 0.09)
  return { el, shade }
})
const [mine, next] = jobs,
  goal = { left: (cols[1] + 9) * k3, top: (60.8 + 147) * k3 },
  grip = mark(mine.el, 300, 160)
tl.set(you, { opacity: 1 }, 4.98).set(you, { opacity: 0 }, 6.42)
follow(you, 4.9, 6.5, [[4.9, [260, 1160]], [5.34, grip, 0.4], [6.3, [1500, 1160], 0.34]])
click(you, 5.34)
const run = img(mine.el, 'ticket-running', { position: 'absolute', left: 0, top: 0, width: '100%', opacity: 0 })
tl.to(mine.el, { z: 230, rotation: 7, duration: 0.18, ease: 'power2.out' }, 5.36)
  .to(mine.shade, { scale: 1.15, opacity: 0.2, x: -60, y: 90, duration: 0.18 }, 5.36)
  .to([mine.el, mine.shade], { ...goal, duration: 0.4, ease: 'power3.inOut' }, 5.4)
  .to([next.el, next.shade], { top: 60.8 * k3, duration: 0.26, ease: 'back.out(1.6)' }, 5.56)
  .to(mine.el, { z: 6, rotation: 0, duration: 0.14, ease: 'power3.in' }, 5.78)
  .to(mine.shade, { scale: 1, opacity: 0.34, x: 0, y: 0, duration: 0.14, ease: 'power3.in' }, 5.78)
  .to([mine.el, mine.shade], { height: 138.6 * k3, duration: 0.1 }, 5.92)
  .set(run, { opacity: 1 }, 5.92)
for (let i = 0; i < 2; i++) {
  const ring = add(plane, { left: goal.left - 20, top: goal.top - 20, width: 218 * k3 + 40, height: 138.6 * k3 + 40, border: '10px solid ' + orange, borderRadius: 44, opacity: 0 })
  tl.fromTo(ring, { scale: 0.9, opacity: 1, z: 3 }, { scale: 1.7, opacity: 0, z: 3, duration: 0.44, ease: 'power2.out', immediateRender: false }, 5.92 + i * 0.09)
}
const busy = add(plane, { left: goal.left - 20, top: goal.top + 300, width: 129 * 3, height: 34 * 3, borderRadius: 60 }, 'clip')
img(busy, 'chip-board', { width: '100%' })
tl.fromTo(busy, { z: 0, scale: 0.3, opacity: 0 }, { z: 110, scale: 1, opacity: 1, duration: 0.3, ease: 'back.out(2)' }, 5.96)

// The bots stand on their work like pieces on a board
const seats = [
  ['Milo', mark(jobs[2].el, 392, 220), 5.86],
  ['Nori', mark(next.el, 380, 215), 5.42],
  ['Pip', mark(mine.el, 392, 235), 5.98],
]
plate(hand, 6, 4.9, 6.7, (t) => {
  for (const [name, at_, a] of seats) {
    const u = at(t, a, a + 0.22),
      [x, y] = spot(at_)
    if (!u) continue
    oval(x / 5, y / 5, 9 * u, 3 * u, '#2a167f55')
    bot(name, u < 1 ? 'work' : 'hop', x / 5, y / 5 + 1 - 150 * (1 - u * u), 1.5, a * 3)
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// 6.3 THEY BROWSE — poster type in five running bands, which are also the way in
const browse = world(4, 6.28, 7.92),
  bands = Array.from({ length: 5 }, (_, i) => {
    const row = add(browse, { left: 0, top: i * 216, width: 1920, height: 217, background: i % 2 ? '#ffc21c' : '#ffd53e' }, 'band'),
      words = add(row, { left: 0, top: 0 }, i % 2 ? 'poster hollow' : 'poster', 'They browse<u></u>'.repeat(6))
    tl.fromTo(row, { x: i % 2 ? 1960 : -1960 }, { x: 0, duration: 0.36, ease: 'expo.out' }, 6.28 + [2, 0, 3, 1, 4][i] * 0.035)
    drive(6.2, 8, () => (words.style.transform = `translateX(${(i % 2 ? -1500 + (now - 12) * 340 : -200 - (now - 12) * 340) - i * 170}px)`))
    return row
  }),
  desk = add(browse, { left: 0, top: 0, width: 868, height: 586, zIndex: 3 })
const windows = [[-210, 40, -11, 'page-export'], [190, -30, 9, 'page-filter'], [0, 0, 0, 'page-open']].map(([x, y, r, page], i) => {
  const el = add(desk, { left: 0, top: 0, width: 868, height: 586, borderRadius: 14 }, 'card'),
    bar = add(el, { left: 0, top: 0, width: 868, height: 44, overflow: 'hidden' })
  img(bar, 'browser', { width: 868 })
  const view = img(el, page, { position: 'absolute', left: 0, top: 44, width: 868 })
  tl.fromTo(el, { scale: 0.1, rotation: -40, x: 0, y: 0 }, { scale: 1, rotation: r, x, y, duration: 0.42, ease: 'back.out(1.5)' }, 6.46 + (2 - i) * 0.05).set(el, { opacity: 0 }, 0).set(el, { opacity: 1 }, 6.46 + (2 - i) * 0.05)
  return { el, view }
})
const front = windows[2].el,
  later = ['page-filter', 'page-export'].map((n) => img(front, n, { position: 'absolute', left: 0, top: 44, width: 868, opacity: 0 })),
  k5 = 868 / 1440,
  tick = [84 * k5, 44 + 430 * k5],
  save = [1200 * k5, 44 + 186 * k5]
camera(desk, 6.28, 8, [
  [0, 0, { fx: 434, fy: 293, s: 1.42, r: -5 }],
  [6.84, 0.18, { fx: tick[0] + 190, fy: tick[1] - 40, s: 2.5, r: 4 }],
  [7.14, 0.2, { fx: save[0] - 120, fy: save[1] + 60, s: 2.7, r: -4 }],
  [7.5, 0.24, { fx: 434, fy: 293, s: 1.5, r: 2 }],
])
follow(pip, 6.5, 8, [[6.5, [1700, 1180]], [6.98, mark(front, ...tick), 0.36], [7.36, mark(front, ...save), 0.26]])
tl.set(pip, { opacity: 1 }, 6.6).set(pip, { opacity: 0 }, 7.72)
click(pip, 7.02)
click(pip, 7.4)
tl.set(later[0], { opacity: 1 }, 7.03).set(later[1], { opacity: 1 }, 7.41)

// — Way in: the picture loses resolution, and code comes back out of it —
const mosaic = document.querySelector('#mosaic').children
function coarse(els, a, b, from, to) {
  drive(0, 99, (t) => {
    const n = t >= a && t < b ? 2 * R(mix(from, to, at(t, a, b))) : 0
    for (const el of els) el.style.filter = n > 3 ? 'url(#mosaic)' : ''
    if (n < 4) return
    mosaic[0].setAttribute('x', n / 2)
    mosaic[0].setAttribute('y', n / 2)
    mosaic[1].setAttribute('width', n)
    mosaic[1].setAttribute('height', n)
    mosaic[4].setAttribute('radius', n / 2)
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// 7.9 THEY CODE — a dark terminal. The headline is a diff
const code = world(5, 7.76, 9.8),
  // Dark blocks eat the coarse picture one by one, and stay as the terminal's background
  dark = plate(code, 0, 0, 99, (t) => {
    c.fillStyle = '#0a1210'
    for (let y = 0; y < 14; y++)
      for (let x = 0; x < 24; x++) if (t > 7.78 + rand(x * 5 + y * 31) * 0.06 + Math.hypot(x - 14, y - 5) * 0.0024) c.fillRect(x * 16, y * 16, 16, 16)
  }),
  print = add(code, { ...full, zIndex: 1 }),
  night = world(6, 7.86, 11.3),
  lap = add(night, { ...full, zIndex: 5 })
coarse([browse], 7.68, 7.89, 2, 40)
coarse([print], 7.89, 8.02, 40, 2)
const lines = [
  ['-', 'You wait.', 92, '#3d1418', '#ff7d7d'],
  ['+', 'They code.', 306, '#0c3a28', '#68f0ac'],
].map(([sign, s, y, back_, color], i) => {
  const row = add(print, { left: 0, top: y, width: 1920, height: 196, background: back_, color }, 'diff', `<em>${i + 1}</em><b>${sign}</b><span></span>`),
    a = 7.94 + i * 0.3
  const said_ = row.lastChild
  drive(7.86, 9.8, (t) => {
    // Each letter tries a few others before it settles
    said_.innerHTML = [...s]
      .map((ch, n) => {
        const u = t - a - n * 0.022
        if (u < 0) return ''
        const v = u < 0.12 ? '01<>/{}#$%&*+='[F(rand(F(now * 24) + n * 7) * 14)] : ch
        return ch === '.' ? `<u style="background:${i ? orange : color}"></u>` : v === '<' ? '&lt;' : v
      })
      .join('')
  })
  tl.fromTo(row, { scaleX: 0 }, { scaleX: 1, transformOrigin: i ? '100% 50%' : '0 50%', duration: 0.26, ease: 'expo.out' }, a - 0.06)
  return row
})
const strike = add(lines[0], { left: 226, top: 100, width: 850, height: 14, background: '#ff7d7d' })
tl.fromTo(strike, { scaleX: 0 }, { scaleX: 1, transformOrigin: '0 50%', duration: 0.2, ease: 'power3.inOut' }, 8.34).to(lines[0], { opacity: 0.45, duration: 0.2 }, 8.44)
const pw = 1460,
  panel = add(lap, { left: 0, top: 0, width: pw, height: 860, borderRadius: 24, background: '#0b0b0c', boxShadow: '0 0 0 2px #2c4a40,0 60px 140px #000', transformOrigin: '0 0', zIndex: 6 }, 'clip'),
  diff = img(panel, 'diff', { position: 'absolute', left: 0, top: 0, width: pw })
tl.set(panel, { transformPerspective: 2100 }, 0)
  .fromTo(panel, { x: 760, y: 1250, rotationX: 60, rotationY: -20, rotation: 14 }, { x: 420, y: 560, rotationX: 38, rotationY: -12, rotation: 7, duration: 0.6, ease: 'expo.out' }, 8.02)
  .to(panel, { x: 330, y: 530, rotation: 4.5, duration: 0.6, ease: 'none' }, 8.62)
drive(8, 9.4, () => (diff.style.transform = `translateY(${-640 * swing(at(now, 15.4, 17.7))}px)`))
push(code, 8.1, 9.4, '0 40%')
const toast = add(lap, { left: 96, top: 850, width: 740, height: 156, borderRadius: 34, background: '#10d583', zIndex: 8 }, 'toast', '<svg viewBox="0 0 11 9" shape-rendering="crispEdges"><path fill="#04241a" d="M0 4h2v2H0zM2 6h2v2H2zM4 4h2v2H4zM6 2h2v2H6zM8 0h2v2H8z"/></svg><b>3/3 tests passed</b>')
tl.fromTo(toast, { x: -900, rotation: -12 }, { x: 0, rotation: -3, duration: 0.34, ease: 'back.out(1.5)' }, 8.72).to(toast, { x: -900, duration: 0.2, ease: 'power3.in' }, 9.16)

// ─────────────────────────────────────────────────────────────────────────────
// 9.2 WORK GOES ON — the code turns out to be on your laptop. You close it. Stars spell the words
const skyTones = ['#2c3183', '#353b94', '#454dab', '#5c66c6', '#7983de'],
  ink2 = '#1b1d57'
plate(night, 0, 9.1, 11.3, (t) => {
  for (let j = 0; j < 54; j++)
    for (let i = 0; i < 96; i++) {
      const n = i * 57 + j * 131,
        far = Math.hypot(i * 4 - 105, j * 4 - 120) / 300
      if (t - 9.2 < far * 0.26 + rand(n + 3) * 0.1) continue
      const deep = (j / 53 - 0.62) * 9 + (rand(n) - 0.5) * 2.4 + 0.35 * S(now * 1.3 + rand(n + 7) * tau)
      box(i * 4, j * 4, 4, 4, skyTones[clamp(R(deep) / 4) * 4])
    }
})
const ground = plate(night, 2, 9.1, 11.3, (t) => {
  oval(23, 66, 13, 13, '#fff3b8')
  c.globalCompositeOperation = 'destination-out'
  oval(18, 63, 11, 11, '#000')
  c.globalCompositeOperation = 'source-over'
  for (let x = 0; x < 384; x++) {
    const y = 182 + R(5 * S(x * 0.016 + 0.6) + 2 * S(x * 0.05))
    box(x, y, 1, 40, '#4a53b5')
    box(x, y, 1, 2, '#8d97f0')
    if (rand(x) > 0.86) box(x, y - 2, 1, 2, '#8d97f0')
    if (rand(x + 9) > 0.7) box(x, y + 7 + R(rand(x + 4) * 22), 2, 1, '#5d67c9')
  }
})
tl.fromTo(ground, { y: 520, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'expo.out' }, 9.26)
const lid = add(lap, { left: 210, top: 390, width: 630, height: 430, transformOrigin: '50% 100%', opacity: 0 })
plate(lid, 1, 9.1, 11.3, () => {
  edge(0, 0, 126, 90, '#c9cdfa', ink2, 2, 4)
  box(4, 2, 118, 1, '#ffffff')
  rect(5, 6, 116, 74, ink2, 2)
}, [0, 0, 126, 86])
const base_ = plate(lap, 7, 9.1, 11.3, (t) => {
  const shut = t > 10
  if (shut) {
    rect(6, 5, 138, 9, ink2, 3)
    rect(8, 7, 134, 5, '#c9cdfa', 2)
    box(10, 7, 130, 1, '#fff')
  } else {
    poly([[14, 4], [136, 4], [144, 12], [6, 12]], ink2)
    poly([[16, 5], [134, 5], [141, 11], [9, 11]], '#aab0f0')
    for (let j = 0; j < 3; j++) for (let i = 0; i < 20; i++) box(17 - j * 2 + i * 6, 6 + j * 2, 4, 1, '#6b73cd')
  }
  rect(3, 12, 144, 9, ink2, 3)
  rect(5, 13, 140, 5, '#dfe1ff', 2)
  box(7, 13, 136, 1, '#fff')
  box(60, 16, 30, 1, '#aab0f0')
}, [30, 160, 150, 26])
plate(night, 8, 10, 11.3, (t) => {
  for (let i = 0; i < 3; i++) {
    const u = mod(now * 0.6 + i / 3, 1),
      n = 3 + R(u * 3),
      X = R(22 + u * 13),
      Y = R(34 - u * 24)
    c.globalAlpha = S(u * pi)
    box(X, Y, n + 1, 1, '#fff3b8')
    box(X, Y + n, n + 1, 1, '#fff3b8')
    for (let k = 1; k < n; k++) box(X + n - k, Y + k, 1, 1, '#fff3b8')
    c.globalAlpha = 1
  }
}, [90, 118, 60, 44])
tl.to(panel, { x: 240, y: 425, rotationX: 0, rotationY: 0, rotation: 0, scale: 570 / pw, height: (360 * pw) / 570, borderRadius: 8, duration: 0.5, ease: 'expo.inOut' }, 9.16)
  .fromTo(lid, { opacity: 0 }, { opacity: 1, duration: 0.12 }, 9.5)
  .fromTo(base_, { y: 300, opacity: 0 }, { y: 0, opacity: 1, duration: 0.3, ease: 'back.out(1.4)' }, 9.42)
  .to(lid, { scaleY: 0.02, duration: 0.18, ease: 'power2.in' }, 9.84)
  .to(panel, { scaleY: 0, y: 800, duration: 0.18, ease: 'power2.in' }, 9.84)
  .set([lid, panel], { opacity: 0 }, 10.02)
shake(lap, 10, 14)
const cloudy = add(night, { ...full, zIndex: 4 }),
  logo = bitmap(44, 40, () => {
    c.setTransform(0.44, 0, 0, 0.26, -6, -4)
    c.fillStyle = '#6a73d6'
    c.fill(new Path2D('M37.1323 73.6672L55.8435 91.9522L49.3132 98.6348L31.1647 80.8997C20.5429 70.5198 20.381 56.4724 31.1046 45.4989C41.4844 34.8771 55.5319 34.7152 66.1537 45.0951L84.3022 62.8302L77.7031 69.5831L58.9918 51.2981C52.4499 44.9052 43.6893 45.1452 37.0902 51.8982C30.6973 58.4401 30.6607 67.343 37.1323 73.6672ZM69.2383 77.3454C75.7098 83.6695 84.6096 83.4279 91.0024 76.886C97.6016 70.1331 97.6397 61.3692 91.0978 54.9763L72.3866 36.6913L78.9857 29.9384L97.1342 47.6734C107.756 58.0533 107.918 72.1007 97.5379 82.7225C86.8144 93.6961 72.7669 93.8579 62.1451 83.478L43.9966 65.7429L50.527 59.0604L69.2383 77.3454Z'))
    c.setTransform(1, 0, 0, 1, 0, 0)
    const d = c.getImageData(0, 0, 44, 40)
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 110 ? 255 : 0
    c.putImageData(d, 0, 0)
  }),
  puffs = [[-58, 6, 17], [-34, 0, 22], [0, -3, 28], [36, 1, 23], [60, 7, 16]]
plate(cloudy, 1, 9.1, 11.3, (t) => {
  const y = 4 + 2 * S(now * 2)
  for (const [i, j, r] of puffs) oval(84 + i, 95 + y + j, r + 1, r * 0.72 + 1, '#8088e4')
  for (const [i, j, r] of puffs) oval(84 + i, 92 + y + j, r, r * 0.72, '#e9eaff')
  for (const [i, j, r] of puffs) oval(84 + i - r * 0.2, 92 + y + j - r * 0.22, r * 0.62, r * 0.36, '#ffffff')
  group(84, 62 + y, () => {
    poly([[-40, -13], [40, -13], [51, 6], [-51, 6]], ink2)
    poly([[-38, -11], [38, -11], [48, 5], [-48, 5]], '#f3f3ff')
    c.drawImage(logo, -22, -14)
    rect(-52, 5, 104, 25, ink2, 3)
    rect(-50, 6, 100, 22, '#cfd2fb', 2)
    box(-49, 6, 98, 1, '#fff')
    box(-50, 24, 100, 3, '#a9aff0')
    for (let i = 0; i < 3; i++) rect(-42 + i * 8, 14, 5, 3, '#5c65c4', 1)
    // Work is running: the lights keep counting.
    for (let i = 0; i < 9; i++) box(-10 + i * 5, 14, 3, 3, mod(F(now * 11) - i, 9) < 4 ? '#46d98f' : '#8f97e6')
    // …and one of them needs you.
    const ping = t > 10.2 ? mod((now - filmTime(10.2)) / 0.75, 1) : 1
    if (ping < 1) for (let k = 0; k < 4; k++) box(43 + (k % 2 ? 1 : -1) * (k < 2 ? 4 + ping * 7 : 0) - 1, 15 + (k % 2 ? 1 : -1) * (k < 2 ? 0 : 4 + ping * 7) - 1, 3, 3, '#ffb36b')
    box(41, 14, 4, 3, '#ff7a2f')
  })
  bot('Pip', 'work', 84 + 24, 57 + y, 2)
}, [196, 58, 170, 122])
tl.fromTo(cloudy, { x: 900 }, { x: 0, duration: 0.5, ease: 'expo.out' }, 9.36)
const chip = add(night, { left: 1405 - 245, top: 890, width: 489, height: 78, borderRadius: 40, zIndex: 7, boxShadow: '0 14px 30px -14px #1b1d57' }, 'clip')
img(chip, 'chip-cloud', { width: '100%' })
tl.fromTo(chip, { y: 50, scale: 0.5, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.32, ease: 'back.out(1.9)' }, 9.76)
// Every lit cell of the words is a star that was somewhere else a moment ago
const stars = [],
  glyphs = {
    w: '10001100011000110101101011101110001',
    o: '01110100011000110001100011000101110',
    r: '11110100011000111110101001001010001',
    k: '10001100101010011000101001001010001',
    g: '01110100011000010111100011000101110',
    e: '11111100001000011110100001000011111',
    s: '01111100001000001110000010000111110',
    n: '10001110011010110011100011000110001',
  }
let across = 192 - 169
for (const ch of 'work goes on') {
  if (glyphs[ch]) for (let i = 0; i < 35; i++) glyphs[ch][i] === '1' && stars.push([across + (i % 5) * 5, 14 + F(i / 5) * 5, false])
  across += ch === ' ' ? 18 : 30
}
for (let i = 0; i < 4; i++) stars.push([across + (i % 2) * 5, 39 + F(i / 2) * 5, true])
plate(night, 3, 9.3, 11.3, (t) => {
  for (let i = 0; i < 70; i++) {
    const on = S(now * 3.4 + i * 2.1) > -0.2
    box(rand(i + 300) * 384, rand(i + 400) * 128, on ? 2 : 1, on ? 2 : 1, i % 3 ? '#a9b1f7' : '#fff3b8')
  }
  stars.forEach(([x, y, last], i) => {
    const a = 9.34 + rand(i) * 0.26,
      u = swing(at(t, a, a + 0.36)),
      X = mix(rand(i + 31) * 384, x, u),
      Y = mix(rand(i + 77) * 150 - 20, y, u) - 14 * S(u * pi)
    if (t < 9.34) return
    const glow = S(now * 4 + i * 1.7) > 0.55
    box(X, Y, u < 0.4 ? 2 : 4, u < 0.4 ? 2 : 4, last ? '#ff7a2f' : glow ? '#ffffff' : '#fff0a8')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 10.8 YOU DECIDE — the light on the computer becomes a sunrise. A person's page: big italics, a pen mark
const decide = world(7, 10.74, 13.05),
  led = [1617, 700]
;['#ff691f', '#ff9550', '#ffc592', '#fff1e4'].forEach((color, i) => {
  const sun = add(decide, { left: led[0] - 2000, top: led[1] - 2000, width: 4000, height: 4000, borderRadius: '50%', background: color })
  tl.fromTo(sun, { scale: 0 }, { scale: 1, duration: 0.56, ease: 'power3.inOut' }, 10.72 + i * 0.075)
})
const big = add(decide, { left: 40, top: -20, width: 860, height: 680 }, 'human mask', '<span style="font-size:640px;color:#ff5a12">You</span>'),
  small = add(decide, { left: 850, top: 650, width: 1000, height: 470 }, 'human mask', '<span style="font-size:460px">decide</span>')
tl.fromTo(big.firstChild, { yPercent: 105, rotation: 9 }, { yPercent: 0, rotation: 0, duration: 0.56, ease: 'expo.out' }, 11.0)
  .fromTo(small.firstChild, { yPercent: 105, rotation: 9 }, { yPercent: 0, rotation: 0, duration: 0.56, ease: 'expo.out' }, 11.14)
const last = add(decide, { left: 1786, top: 956, width: 66, height: 66, background: orange, borderRadius: '50%' })
tl.fromTo(last, { scale: 0 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' }, 11.4)
const k8 = 1010 / 680,
  letter = add(decide, { left: 826, top: 170, width: 1010, height: 362.7 * k8, borderRadius: 28, zIndex: 4 }, 'card')
img(letter, 'question', { position: 'absolute', left: 0, top: 0, width: 1010 })
tl.fromTo(letter, { x: led[0] - 1331, y: led[1] - 440, scale: 0.05, rotation: 40 }, { x: 0, y: 0, scale: 1, rotation: 3, duration: 0.5, ease: 'expo.inOut' }, 10.84)
const row = [26.9 * k8, 138.9 * k8, 626.3 * k8, 40.2 * k8],
  pen = add(letter, { left: row[0] - 40, top: row[1] - 34, width: 420, height: row[3] + 68 }, '', '<svg viewBox="0 0 420 128" width="420" height="128" fill="none" stroke="#ff5a12" stroke-width="9" stroke-linecap="round"><path pathLength="1" stroke-dasharray="1.02" d="M330 22C230 4 96 6 40 34C-8 60 10 108 110 116C220 124 372 118 398 74C414 42 330 14 214 16"/></svg>')
tl.set(pen, { opacity: 0 }, 0).set(pen, { opacity: 1 }, 11.66).fromTo(pen.querySelector('path'), { strokeDashoffset: 1.02 }, { strokeDashoffset: 0, duration: 0.3, ease: 'power2.inOut' }, 11.66)
tl.set(you, { opacity: 1 }, 11.24).set(you, { opacity: 0 }, 12.3)
follow(you, 11.2, 12.4, [[11.2, [1500, 1190]], [11.64, mark(letter, row[0] + 330, row[1] - 6), 0.4], [11.9, mark(letter, row[0] + 190, row[1] + 36), 0.22], [12.3, [1240, 1190], 0.3]])
click(you, 11.94)
push(decide, 11.3, 12.5, '1819px 989px')
// The answer leaves as a letter
const post = plate(decide, 5, 11.9, 12.8, () => mail(40, 27), [0, 0, 80, 54])
post.style.left = '1131px'
post.style.top = '304px'
tl.to(letter, { scale: 0.2, rotation: -10, duration: 0.16, ease: 'power3.in' }, 11.98)
  .set(letter, { opacity: 0 }, 12.14)
  .fromTo(post, { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1.1, duration: 0.1, ease: 'back.out(2)' }, 12.11)
  .to(post, { x: -190, y: 90, rotation: 14, scale: 0.9, duration: 0.13, ease: 'power2.out' }, 12.2)
  .to(post, { x: 1100, y: -560, rotation: -24, scale: 0.7, duration: 0.22, ease: 'power3.in' }, 12.33)

// — 12.5 Everything falls into the full stop, and the full stop is Bao —
drive(12.4, 13.1, (t) => {
  const u = at(t, 12.5, 12.84)
  decide.style.clipPath = u ? `circle(${mix(2150, 0, u ** 0.6 * (2 - u ** 0.6))}px at 1819px 989px)` : ''
})
tl.to([big, small], { scale: 0.2, transformOrigin: (i) => (i ? '919px 349px' : '1761px 1085px'), duration: 0.34, ease: 'power3.in' }, 12.5)
  .set(dot_, { x: 1819, y: 989, scaleX: 1.1, scaleY: 1.1, borderRadius: '50%', opacity: 1 }, 12.5)
  .to(dot_, { borderRadius: '0%', duration: 0.2, ease: 'steps(4)' }, 12.72)
  .to(dot_, { x: 300, duration: 0.24, ease: 'power1.in' }, 12.78)
  .to(dot_, { y: 640 + lower * 5, duration: 0.12, ease: 'power2.out' }, 12.78)
  .to(dot_, { y: 755 + lower * 5, scaleX: 1, scaleY: 1, duration: 0.12, ease: 'power2.in' }, 12.9)
  .set(dot_, { opacity: 0 }, 13.03)
  .set(art, { scale: 1 }, 13.01)

// 13.0 Evening in the same valley
plate(world(6, 12.4, 15.7), 0, 12.4, 15.7, () => valley(places.dusk))

// ─────────────────────────────────────────────────────────────────────────────
// 15.0 JOIN THE WAITLIST — the evening sun grows until the frame is white. The name folds into its own dot,
// and the dot, which has been in every scene, opens the address: ngerti.in. Then it looks at you.
// Beats: the dot is alone at 29.25 in the film, the line rises on the bar at 30, and the dot wakes at 30.75.
{
  const last_ = world(8, 15, 99)
  // The sun is the same disc as in the valley, so the white starts exactly where it already shines
  plate(last_, 0, 15, 99, (t) => {
    const [sx, sy, sr] = places.dusk.sun,
      reach = sr + 330 * at(t, 15.05, 15.65) ** 2
    for (let y = 0; y < 27; y++)
      for (let x = 0; x < 48; x++) {
        const far = Math.hypot(x * 8 + 4 - sx, y * 8 + 4 - sy) + (rand(x * 31 + y * 7) - 0.5) * 34
        if (far < reach - 16) box(x * 8, y * 8, 8, 8, '#fff')
        else if (far < reach + 14) box(x * 8, y * 8, 8, 8, far < reach ? '#fffbe8' : '#fff0c4')
      }
  })
  const big_ = 300,
    base_ = 688, // the line both the word and the dot stand on
    side = 72, // the dot
    word = (text) => {
      const el = add(last_, { top: base_ - big_, height: big_ * 1.32 }, 'mask loud', `<span>${text}</span>`)
      Object.assign(el.style, { fontSize: big_ + 'px', lineHeight: big_ * 1.32 + 'px', letterSpacing: '-.035em' })
      return el
    },
    [before, after] = [word('nge<i style="font-style:normal;letter-spacing:.005em">r</i>ti'), word('in')],
    gap = [18, 6],
    widths = [before, after].map((el) => el.firstChild.offsetWidth),
    left_ = (1920 - widths[0] - widths[1] - side - gap[0] - gap[1]) / 2 - 5, // centred on the ink, not on the advance widths
    dotX = left_ + widths[0] + gap[0]
  Object.assign(before.style, { left: left_ + 'px', width: widths[0] + 'px' })
  Object.assign(after.style, { left: dotX + side + gap[1] + 'px', width: widths[1] + 'px' })
  tl.fromTo(before.firstChild, { xPercent: 103 }, { xPercent: 0, duration: 0.5, ease: 'expo.out' }, 16.12)
    .fromTo(after.firstChild, { xPercent: -106 }, { xPercent: 0, duration: 0.5, ease: 'expo.out' }, 16.12)

  const from_ = [(139 + spell[6].x - 5 + point.w / 2 - point.pad) * 5, (131 + lower - 6) * 5]
  tl.to(art, { scale: 0, duration: 0.34, ease: 'back.in(1.3)', transformOrigin: from_.map((v) => v + 'px').join(' ') }, 15.41)
  const last = add(last_, { left: dotX, top: base_ - side, width: side, height: side, zIndex: 3, opacity: 0, transformOrigin: '50% 100%' }, '',
      `<svg viewBox="0 0 12 12" width="${side}" height="${side}" shape-rendering="crispEdges" style="display:block"><path fill="${orange}" d="M0 0h12v12H0z"/><g><path fill="${ink}" d="M3 4h2v3H3zM7 4h2v3H7z"/><path fill="#fff" d="M3 4h1v1H3zM7 4h1v1H7z"/></g><path fill="${ink}" d="M3 6h2v1H3zM7 6h2v1H7z"/></svg>`),
    open = last.querySelector('g'),
    shut = last.querySelector('g + path')
  tl.set(last, { opacity: 1 }, 15.7)
    .fromTo(last, { x: from_[0] - dotX - side / 2, y: from_[1] - base_ + side / 2, scale: 0.3 }, { scale: 1.5, duration: 0.14, ease: 'back.out(3)' }, 15.7)
    .to(last, { x: 0, y: 0, scale: 1, duration: 0.28, ease: 'power3.inOut' }, 15.86)
    // It wakes up, looks up at the line above, then at you
    .set([open, shut], { opacity: 0 }, 15)
    .set(shut, { opacity: 1 }, 17.05)
    .to(last, { scaleY: 0.72, scaleX: 1.18, duration: 0.1, ease: 'power2.in' }, 17.12)
    .to(last, { scaleY: 1, scaleX: 1, duration: 0.7, ease: 'elastic.out(1.2,0.4)' }, 17.25)
    .set(shut, { opacity: 0 }, 17.25)
    .set(open, { opacity: 1, y: -2 }, 17.25)
    .set(open, { y: 0 }, 18)
  for (const a of [18.75, 18.95, 20.25]) tl.set(open, { opacity: 0 }, a).set(shut, { opacity: 1 }, a).set(open, { opacity: 1 }, a + 0.09).set(shut, { opacity: 0 }, a + 0.09)

  const call = add(last_, { left: 0, top: 270, width: 1920, height: 130 }, 'loud mask', letters_('Join the waitlist now'))
  Object.assign(call.style, { font: '650 92px/130px DM', letterSpacing: '-.04em', textAlign: 'center' })
  tl.fromTo(call.children, { yPercent: 110 }, { yPercent: 0, duration: 0.5, ease: 'expo.out', stagger: 0.012 }, 16.5)
}

function paint(t) {
  T = t
  for (const run_ of drives) run_(t)
  const keep = c
  c = sign
  c.setTransform(5, 0, 0, 5, 0, 0)
  c.imageSmoothingEnabled = false
  c.clearRect(0, 0, W, H)
  c.translate(0, lower)
  if (t < 2) brand(now, false, nameplate)
  if (t > 13 && t < 15.8) brand(37.5 + now - filmTime(13), true, nameplate)
  c = keep
}
tl.to({}, { duration: 0.01 }, 20.99)
await Promise.all(waits)
