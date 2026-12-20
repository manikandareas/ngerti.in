const canvas = document.querySelector('canvas')
let c = canvas.getContext('2d', { alpha: false })
c.imageSmoothingEnabled = false
const W = 384,
  H = 216,
  pi = Math.PI,
  tau = pi * 2,
  S = Math.sin,
  C = Math.cos,
  R = Math.round,
  F = Math.floor
const navy = '#132c50',
  black = '#17243b',
  violet = '#343563',
  cream = '#fff2c7',
  white = '#fffdee',
  gold = '#ffbd24',
  light = '#fff17b',
  red = '#ee3942',
  cherry = '#a61e41',
  orange = '#ff691f',
  green = '#68d64d',
  sea = '#105c7f',
  teal = '#158582'
const clamp = (x) => Math.max(0, Math.min(1, x)),
  at = (t, a, b) => clamp((t - a) / (b - a)),
  smooth = (u) => u * u * (3 - 2 * u),
  m = (t, a, b) => smooth(at(t, a, b)),
  e = (t, a, b) => 1 - (1 - at(t, a, b)) ** 3,
  back = (t, a, b) => {
    let k = at(t, a, b) - 1
    return 1 + 2.70158 * k * k * k + 1.70158 * k * k
  },
  mix = (a, b, f) => a + (b - a) * f,
  rand = (n) => {
    let u = S(n * 241.743 + 6.167) * 9331.9
    return u - F(u)
  },
  mod = (x, m) => ((x % m) + m) % m
let T = 0,
  beat = 0
function box(x, y, w, h, color) {
  if (!w || !h) return
  c.fillStyle = color
  c.fillRect(R(x), R(y), R(w), R(h))
}
function group(x, y, f, s = 1, a = 0) {
  c.save()
  c.translate(R(x), R(y))
  if (s !== 1) c.scale(s, s)
  if (a) c.rotate(a)
  f()
  c.restore()
}
function line(x, y, X, Y, col, sz = 1) {
  x = R(x)
  y = R(y)
  X = R(X)
  Y = R(Y)
  let n = Math.max(Math.abs(X - x), Math.abs(Y - y)) || 1
  c.fillStyle = col
  for (let i = 0; i <= n; i++)
    c.fillRect(R(x + ((X - x) * i) / n), R(y + ((Y - y) * i) / n), sz, sz)
}
function rect(x, y, w, h, col, n = 2) {
  x = R(x)
  y = R(y)
  w = R(w)
  h = R(h)
  n = Math.min(n, F(w / 2), F(h / 2))
  box(x + n, y, w - 2 * n, h, col)
  box(x, y + n, w, h - n * 2, col)
  if (n > 2) {
    box(x + 1, y + n - 2, w - 2, h - n * 2 + 4, col)
    box(x + n - 2, y + 1, w - n * 2 + 4, h - 2, col)
  }
}
function edge(x, y, w, h, col, ink = navy, b = 2, n = 3) {
  rect(x, y, w, h, ink, n)
  rect(x + b, y + b, w - 2 * b, h - 2 * b, col, Math.max(1, n - 1))
}
function oval(x, y, rx, ry, col) {
  x = R(x)
  y = R(y)
  ry = R(ry)
  if (ry < 1) return
  c.fillStyle = col
  for (let k = -ry; k <= ry; k++) {
    let w = R(rx * Math.sqrt(1 - (k / (ry + 0.28)) ** 2))
    c.fillRect(x - w, y + k, 2 * w + 1, 1)
  }
}
function dot(x, y, r, color) {
  oval(x, y, r, r, color)
}
function letters(
  s,
  x,
  y,
  sz,
  color = navy,
  weight = 740,
  align = 'center',
  font = 'DM',
  max = 999,
) {
  c.textAlign = align
  c.fillStyle = color
  c.font = weight + ' ' + sz + 'px ' + font + ',Arial,sans-serif'
  c.textBaseline = 'alphabetic'
  c.fillText(s, R(x), R(y), max)
}
function shine(x, y, s = 3, col = white) {
  s = R(s)
  if (!s) return
  box(x - s, y, s * 2 + 1, 1, col)
  box(x, y - s, 1, s * 2 + 1, col)
  if (s >= 4) box(x - 1, y - 1, 3, 3, col)
}
function burst(x, y, t, color = gold, n = 9, size = 35) {
  if (t < 0 || t >= 1) return
  for (let i = 0; i < n; i++) {
    let a = (i * tau) / n + 0.34,
      d = 6 + size * (1 - (1 - t) ** 3) * (0.7 + 0.35 * rand(i))
    shine(x + C(a) * d, y + S(a) * d * 0.79 + 11 * t * t, (1 - t) * 4.4, i % 3 ? color : white)
  }
}
const pixels = {}
for (const [n, [pal, rows]] of Object.entries(cast)) {
  const list = []
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      let ch = rows[y][x]
      if (ch !== '.') list.push([x - 16, y - 16, pal[parseInt(ch, 16)]])
    }
  pixels[n] = list
}
const sprites = {}
function bitmap(w, h, fn) {
  const target = document.createElement('canvas')
  target.width = w
  target.height = h
  const prev = c
  c = target.getContext('2d')
  c.imageSmoothingEnabled = false
  fn()
  c = prev
  return target
}
function buddy(n, x, y, s = 2, hat = false) {
  let k = n + s + hat
  if (!sprites[k]) sprites[k] = bitmap(40 * s, 40 * s, () => drawBuddy(n, 20 * s, 20 * s, s, hat))
  c.drawImage(sprites[k], R(x) - 20 * s, R(y) - 20 * s)
}
function drawBuddy(n, x, y, s, hat) {
  const b = pixels[n]
  x = R(x)
  y = R(y)
  for (const [i, j] of b) box(x + i * s - 1, y + j * s - 1, s + 2, s + 2, navy)
  for (const [i, j, col] of b) box(x + i * s, y + j * s, s, s, col)
  if (hat) {
    edge(x - 9 * s, y - 12 * s, 18 * s, 6 * s, '#1665ae', navy, 1, 3)
    box(x - 7 * s, y - 12 * s, 12 * s, s, '#5cb8ff')
    box(x - 8 * s, y - 8 * s, 17 * s, s, gold)
    rect(x - 4 * s, y - 7 * s, 16 * s, 2 * s, navy, 1)
    dot(x + 3 * s, y - 10 * s, s, light)
  }
}
function stamp(x, y, k = 1) {
  dot(x, y, 7 * k, cherry)
  dot(x, y - k, 6 * k, red)
  dot(x - 2 * k, y - 3 * k, 2 * k, '#ff8577')
  for (let j = 0; j < 4; j++)
    dot(x + R(C((j * pi) / 2) * 2 * k), y + R(S((j * pi) / 2) * 2 * k) - k, k, white)
  dot(x, y - k, k, gold)
}
function mail(x, y, s = 1, angle = 0) {
  let k = 'mail'
  if (!sprites[k])
    sprites[k] = bitmap(80, 54, () =>
      group(40, 27, () => {
        edge(-38, -24, 76, 49, '#f0b468', navy, 2, 3)
        box(-35, -21, 70, 41, '#ffdc92')
        box(-35, -21, 70, 32, '#fff1c6')
        line(-34, 19, -8, 1, '#e69d62', 2)
        line(7, 1, 33, 19, '#e69d62', 2)
        for (let j = 0; j < 21; j++) box(-35 + R(j * 1.65), -22 + j, 70 - R(j * 1.65) * 2, 1, white)
        line(-35, -21, 0, 1, '#b76544')
        line(0, 1, 35, -21, '#b76544')
        box(-34, -22, 68, 2, '#fffef7')
        stamp(0, -1)
      }),
    )
  group(x, y, () => c.drawImage(sprites[k], -40, -27), s, angle)
}
function tree(x, y, s = 1, a = 1) {
  group(
    x,
    y,
    () => {
      box(-2, -16, 5, 18, '#5a3544')
      box(-1, -15, 2, 16, '#bd7944')
      for (let [u, v, r] of [
        [-6, -16, 8],
        [5, -17, 8],
        [0, -23, 10],
      ]) {
        dot(u, v, r + 1, '#176048')
        dot(u, v - 1, r, a ? '#198956' : '#12796a')
        dot(u - 2, v - 3, r - 2, a ? '#63c932' : '#31b56b')
        oval(u - 2, v - 6, r - 4, 2, a ? '#b4eb3c' : '#82dd50')
      }
      for (let i = 0; i < 10; i++) {
        let xx = -11 + F(rand(i) * 22),
          yy = -16 - F(rand(i + 1) * 11)
        box(xx, yy, 2, 1, i % 2 ? '#a9e947' : '#268749')
      }
      if (a) {
        for (const [u, v] of [
          [-7, -17],
          [6, -21],
          [-2, -25],
          [8, -15],
        ]) {
          dot(u, v, 2, '#df4a2b')
          box(u - 1, v - 1, 2, 2, gold)
        }
      }
    },
    s,
  )
}
function house(x, y, s = 1, roof = red) {
  group(
    x,
    y,
    () => {
      edge(-14, -14, 30, 15, cream, navy, 1, 1)
      box(7, -22, 4, 10, cherry)
      box(6, -23, 6, 2, navy)
      for (let i = 0; i < 10; i++) {
        let w = i + 8
        box(-w, -23 + i, 2 * w + 2, 1, navy)
        box(-w + 2, -23 + i, w * 2 - 2, 1, roof)
        box(-w + 2, -23 + i, 4, 1, '#ffa552')
      }
      box(-14, -13, 29, 2, '#efa164')
      box(-10, -9, 5, 9, '#814342')
      box(2, -9, 9, 6, sea)
      box(3, -8, 7, 3, '#7decff')
      box(6, -9, 1, 6, cream)
    },
    s,
  )
}
