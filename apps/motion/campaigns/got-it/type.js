// All of the film's own lettering. A look changes the face, the spacing and the pixel treatment.
// The brand opening and ending keep their DM Sans.
const look = () => window.__look ?? {}

function setType(k, size, weight, screen = 5) {
  // A pixel face stays sharp only when one of its cells is a whole number of screen pixels.
  const wanted = size * (k.scale ?? 1),
    sz = k.cell ? Math.max(1, R(wanted * k.cell * screen)) / screen / k.cell : wanted
  c.font = `${k.weight ?? weight} ${sz}px ${k.font ?? 'DM'},Arial,sans-serif`
  c.letterSpacing = (k.track ?? 0) * sz + 'px'
  c.textBaseline = 'alphabetic'
  return sz
}

// A pixel face with one weight gains a cell on every stroke.
function fatten(k, s, x, y, sz) {
  if (!k.bold) return
  c.lineJoin = 'miter'
  c.strokeStyle = c.fillStyle
  c.lineWidth = k.bold * sz
  c.strokeText(s, x, y)
}

// UI text. Returns its width, for the cursors.
function label(s, x, y, size, color, weight, align = 'center', kind = 'ui') {
  c.save()
  const k = look()[kind] ?? {}
  const sz = setType(k, size, weight)
  c.textAlign = align
  c.fillStyle = color
  fatten(k, s, x, y, sz)
  c.fillText(s, x, y)
  const width = c.measureText(s).width
  c.restore()
  return width
}

const mixed = (a, b, u) => {
  const n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
    p = n(a),
    q = n(b)
  return p.map((v, i) => R(v + (q[i] - v) * u))
}
const seed = ['..ll...gg', '.lggl.ggd', '..dggggd.', '...dggd..', '....d....', '....d....']
const fruit = [
  '....dgg.',
  '..oddoo.',
  '.oloooo.',
  'olloooor',
  'oooooorr',
  'ooooorrr',
  '.oooorr.',
  '..orrr..',
]
const bits = { d: '#1f5a35', g: '#6fcf57', l: '#b5ee78', o: '#ff7a26', r: '#c9480f' }

// Letters rebuilt from the film's own pixels: fill, lit top edge, shaded foot, outline, depth.
function pressed(s, size, k) {
  const id = JSON.stringify([s, size, k])
  if (cache[id]) return cache[id]
  const g = k.grid,
    pad = 14,
    probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true }),
    prev = c
  c = probe
  const sz = setType(k, size / g, 820, 1)
  const w = Math.ceil(c.measureText(s).width) + 2 * pad,
    h = Math.ceil(sz * 1.3) + 2 * pad,
    base = Math.ceil(sz * 0.95) + pad
  probe.canvas.width = w
  probe.canvas.height = h
  setType(k, size / g, 820, 1)
  // The full stop becomes the fruit the tree carries at the end.
  const body = k.fruit ? s.replace('.', '') : s
  c.fillText(body, pad, base)
  const end = pad + c.measureText(body).width
  c = prev
  const px = probe.getImageData(0, 0, w, h),
    d = px.data,
    on = new Uint8Array(w * h)
  for (let i = 0; i < on.length; i++) on[i] = d[i * 4 + 3] > 118 ? 1 : 0
  const hit = (m, x, y) => x >= 0 && y >= 0 && x < w && y < h && m[y * w + x]
  // Curves can leave a one-pixel nub at their peak.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (!hit(on, x - 1, y) && !hit(on, x + 1, y) && !(hit(on, x, y - 1) && hit(on, x, y + 1)))
        on[y * w + x] = 0
  const ring = (m, n) => {
    const out = new Uint8Array(m)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let j = -n; j <= n && !out[y * w + x]; j++)
          for (let i = -n; i <= n; i++)
            if (i * i + j * j <= n * n + 0.5 && hit(m, x + i, y + j)) {
              out[y * w + x] = 1
              break
            }
    return out
  }
  const put = (x, y, rgb) => d.set([...rgb, 255], (y * w + x) * 4)
  const solid = (hex) => mixed(hex, hex, 0)
  d.fill(0)
  const paintMask = (m, dx, dy, hex) => {
    const rgb = solid(hex)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) if (hit(m, x - dx, y - dy)) put(x, y, rgb)
  }
  // Outside in, so each layer covers the one below.
  const rings = []
  let m = on
  for (const [n, hex] of k.outline ?? []) rings.push([(m = ring(m, n)), hex])
  if (k.drop) {
    const [dx, dy, hex] = k.drop,
      n = Math.max(Math.abs(dx), Math.abs(dy))
    for (let i = n; i > 0; i--) paintMask(m, R((dx * i) / n), R((dy * i) / n), hex)
  }
  for (const [ringed, hex] of rings.reverse()) paintMask(ringed, 0, 0, hex)
  const cap = base - R(sz * 0.72)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (hit(on, x, y)) {
        const [a, b] = k.fill,
          u = Math.max(0, Math.min(1, (y - cap) / (base - cap))),
          step = Math.floor(u * 5) / 5,
          lit = k.lit && !hit(on, x, y - 1),
          foot = k.foot && !hit(on, x, y + 1)
        put(x, y, lit ? solid(k.lit) : foot ? solid(k.foot) : mixed(a, b ?? a, step))
      }
  probe.putImageData(px, 0, 0)
  const n = sz > 48 ? 2 : 1
  const stamp = (art, x, y, n = 1) =>
    art.forEach((row, j) =>
      [...row].forEach((v, i) => {
        if (v === '.') return
        probe.fillStyle = bits[v]
        probe.fillRect(R(x) + i * n, R(y) + j * n, n, n)
      }),
    )
  if (k.fruit && body !== s) {
    const fx = R(end) + 2,
      fy = base - 8 * n
    probe.fillStyle = k.outline?.[0][1] ?? ink
    for (const [x, y, wide, high] of [
      [0, 3, 8, 3],
      [1, 2, 6, 5],
      [2, 1, 4, 7],
    ])
      probe.fillRect(fx + x * n - 1, fy + y * n - 1, wide * n + 2, high * n + 2)
    stamp(fruit, fx, fy, n)
  }
  if (k.sprout) {
    // One seedling on the last tall letter.
    const tops = []
    for (let x = pad; x < w - pad; x++)
      for (let y = 0; y < h; y++)
        if (hit(on, x, y)) {
          tops.push([x, y])
          break
        }
    const high = Math.min(...tops.map(([, y]) => y)),
      run = tops.filter(([, y]) => y <= high + 2),
      last = run.filter(([x]) => x > run.at(-1)[0] - 6)
    const [x, y] = last[last.length >> 1]
    stamp(seed, x - 4 * n, y - 5 * n, n)
  }
  return (cache[id] = { art: probe.canvas, w: w * g, h: h * g, base: base * g, pad: pad * g })
}

// A plank on two vines that hang from the top of the frame
function signboard(x, y, half, h) {
  for (const d of [-1, 1]) {
    const vx = x + d * (half - 14)
    box(vx - 1, -40, 3, y + 44, '#1f5a35')
    box(vx, -40, 1, y + 44, '#6fcf57')
    leaf(vx + 1, y - 5, d, 0.8)
  }
  rect(x - half + 1, y + 4, half * 2, h, '#17243626', 4)
  edge(x - half, y, half * 2, h + 2, '#a5653c', '#4a2718', 2, 4)
  rect(x - half + 2, y + 2, half * 2 - 4, h - 5, '#e9b074', 3)
  box(x - half + 5, y + 2, half * 2 - 10, 1, '#ffdca8')
  for (let i = 0; i < 9; i++) {
    const w = 10 + rand(i) * 26
    box(
      x - half + 6 + rand(i + 20) * (half * 2 - 14 - w),
      y + 6 + ((i * 7) % (h - 12)),
      w,
      1,
      '#d6965a',
    )
  }
}

// Display lettering, centred on x with its baseline on y.
function title(s, x, y, size, color = ink) {
  const k = look().title
  if (!k) return letters(s, x, y, size, color, 820)
  c.save()
  y += (k.dy ?? 0) * size
  if (k.sign) {
    setType(k, size, 820)
    signboard(R(x), R(y - size * 0.8), R(c.measureText(s).width / 2 + size * 0.4), R(size * 1.04))
  }
  if (k.grid) {
    const p = pressed(s, size * (k.scale ?? 1), { ...k, scale: 1 })
    c.imageSmoothingEnabled = false
    c.drawImage(p.art, R(x - p.w / 2), R(y - p.base), p.w, p.h)
  } else {
    const sz = setType(k, size, 820)
    c.textAlign = 'center'
    c.lineJoin = 'round'
    if (k.drop) {
      const [dx, dy, hex] = k.drop,
        reach = (k.outline ?? []).reduce((n, [w]) => n + w, 0)
      c.fillStyle = c.strokeStyle = hex
      c.lineWidth = reach * 2
      for (let i = 1; i >= 0.05; i -= 0.1) {
        if (reach) c.strokeText(s, x + dx * i, y + dy * i)
        c.fillText(s, x + dx * i, y + dy * i)
      }
    }
    let n = (k.outline ?? []).reduce((n, [w]) => n + w, 0)
    for (const [w, hex] of [...(k.outline ?? [])].reverse()) {
      c.strokeStyle = hex
      c.lineWidth = n * 2
      c.strokeText(s, x, y)
      n -= w
    }
    c.fillStyle = k.fill?.[0] ?? color
    fatten(k, s, x, y, sz)
    if (k.fill?.[1]) {
      const g = c.createLinearGradient(0, y - sz * 0.72, 0, y)
      k.fill.forEach((hex, i) => g.addColorStop(i, hex))
      c.fillStyle = g
    }
    if (k.dot && s.includes('.')) {
      // The full stop carries the brand orange.
      const w = c.measureText(s).width,
        body = s.replace('.', '')
      c.textAlign = 'left'
      c.fillText(body, x - w / 2, y)
      c.fillStyle = k.dot
      c.fillText('.', x - w / 2 + c.measureText(body).width, y)
    } else c.fillText(s, x, y)
  }
  c.restore()
}
