function waves(t, x, y, w) {
  for (let j = 0; j < w; j++) {
    let r = 0.1 + 0.9 * (1 - Math.abs((2 * j) / w - 1)),
      h =
        2 + Math.abs(r * (4 * S(j * 3.5 + t * 12) + 14 * S(j * 0.19 + t * 4) * C(j * 0.65 - t * 3)))
    let col = j % 8 < 4 ? '#ff722f' : '#ff9947'
    round(x + 3 * j, y - h * 0.5, 1.6, h, 1, col)
  }
}
function ring(x, y, t, col) {
  if (t < 0 || t > 0.43) return
  let p = t / 0.43
  fade(1 - p, () => {
    c.beginPath()
    c.arc(x, y, 4 + p * 14, 0, pi * 2)
    c.strokeStyle = col
    c.lineWidth = 1.7
    c.stroke()
    c.beginPath()
    c.arc(x, y, 3 + p * 5, 0, pi * 2)
    c.fillStyle = col
    c.fill()
  })
}

function nori(t) {
  garden(45 + t * 0.9)
  drifting(19)
  tileWipe(
    0.595 + 0.051 * m(t, 21.5, 22.3) + 0.39 * m(t, 23.03, 23.6),
    () => box(0, 0, 384, 216, '#fff'),
    0,
    4,
  )
  let u = e(t, 21.5, 21.96),
    f = m(t, 23.09, 23.82)
  fade(1 - f, () => buddy('Nori', 190 + 58 * f, 98 + 2 * S(7 * t) - 29 * u, 2))
  showDraft(t)
  if (t < 21.99)
    front(() =>
      group(192 + 118 * (1 - u), 62 + 46 * u - 46 * S(pi * u), () =>
        mail(0, 0, 1.1 - u * 0.57, 0.32 - u * 0.32),
      ),
    )
  if (f > 0)
    front(() => {
      const x = 54 + 168 * f
      fade(m(t, 23.09, 23.21) * (1 - m(t, 23.72, 23.91)), () => {
        box(x, 134 - 130 * f, 1.25, 31 + 177 * f, orange)
        shine(x + 1, 148 - 54 * f, 3, light)
      })
    })
}

function pathWorld(t) {
  const v = at(t, 26.42, 29.52),
    cam = m(t, 26.55, 29.54)
  skyDay(67 + cam * 420)
  for (let n = 0; n < 3; n++) {
    let col = ['#599f8f', '#6cba58', '#92d042'][n],
      shift = cam * (127 + n * 120)
    for (let x = 0; x < 384; x++) {
      let h = 130 + n * 18 + S((x + shift) * 0.024 + n) * 14 + C((x + shift) * 0.041) * 7
      box(x, h, 1, 216 - h, col)
      if (x % 3 === 0) box(x, h, 3, 1, '#c6e75e')
    }
  }
  for (let i = 0; i < 13; i++) {
    let x = i * 65 - cam * 422
    if (x < -45 || x > 420) continue
    if (i % 3 === 2) {
      house(x, 157, 0.84, i % 2 ? '#ee6144' : '#3d8e90')
      tree(x + 20, 160, 0.76, 1)
    } else {
      tree(x, 160 + S(i) * 4, 1 + rand(i) * 0.56, i % 2)
    }
  }
  const goal = 719 - cam * 422,
    gy = 119
  pathPhone(goal, gy)
  function yAt(x) {
    return 165 + 17 * S(x * 0.02 + 0.7) + 6 * S(x * 0.036)
  }
  const pt = 40 + v * 674
  let ox = cam * 422,
    tx = pt - ox
  for (let x = 0; x < Math.min(384, tx); x++) {
    let y = yAt(x + ox)
    box(x, y, 1, 17, '#256745')
    box(x, y - 1, 1, 14, '#ffedac')
    box(x, y, 1, 12, '#28b779')
    box(x, y, 1, 2, '#9ced74')
    if (mod(x + R(ox), 15) < 8) box(x, y + 6, 1, 1, '#e9fb94')
  }
  let ty = yAt(pt) + 5 - 32 * m(t, 29.12, 29.56)
  for (let i = 0; i < 15; i++)
    box(
      tx - i * 3,
      ty - 3 + S(i * 0.81 + v * 2) * i * 0.52,
      6 - 0.34 * i,
      6 - 0.34 * i,
      i % 2 ? orange : gold,
    )
  rect(tx - 6, ty - 6, 13, 13, orange, 2)
  box(tx - 4, ty - 4, 8, 3, '#ffcf53')
  burst(tx, ty, (v - 0.887) * 7, light, 10, 40)
  for (let i = 0; i < 14; i++) blooms(i * 62 - cam * 475, 214 + S(i) * 6, 0.82)
  drifting(cam * 227)
  if (t < 27) tileWipe(1 - m(t, 26.43, 27), () => box(0, 0, W, H, '#fff'), 1, 4)
}

function caption(t) {
  const d = lines.find(([a, b]) => t >= a && t <= b)
  if (!d) return
  let [a, b, who, s] = d
  let sz = 10.8
  c.font = '660 ' + sz + 'px DM, Arial'
  let w = c.measureText(s).width
  fade(Math.min(e(t, a, a + 0.055), 1 - m(t, b - 0.06, b)), () => {
    const y = 199
    round(192 - w / 2 - 13, y - 12, w + 26, 20, 5, '#132033ed')
    box(192 - w / 2 - 7, y - 4, 3, 5, who === 'Teman' ? '#83d6ff' : '#ff934b')
    letters(s, 194, y + 2, sz, '#ffffff', 660)
  })
}
