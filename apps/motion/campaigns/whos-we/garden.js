const cache = {}
function layer(key, w, h, fn, x = 0, y = 0) {
  if (!cache[key]) cache[key] = bitmap(w, h, fn)
  c.drawImage(cache[key], R(x), R(y))
}
function poly(p, col) {
  let ys = p.map((v) => v[1]),
    low = F(Math.min(...ys)),
    top = Math.ceil(Math.max(...ys))
  for (let y = low; y < top; y++) {
    const xx = []
    for (let j = 0; j < p.length; j++) {
      const a = p[j],
        b = p[(j + 1) % p.length]
      if (a[1] > y != b[1] > y) xx.push(R(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])))
    }
    xx.sort((a, b) => a - b)
    for (let j = 0; j < xx.length; j += 2) box(xx[j], y, xx[j + 1] - xx[j], 1, col)
  }
}
function grad(y, h, colors, w = 600) {
  let g = c.createLinearGradient(0, y, 0, y + h)
  colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col))
  c.fillStyle = g
  c.fillRect(0, y, w, h)
}
function puff(x, y, s, sd) {
  group(
    x,
    y,
    () => {
      const lumps = [
        [-69, -1, 9],
        [-57, -6, 15],
        [-36, -19, 24],
        [-15, -29, 30],
        [2, -45, 24],
        [19, -33, 24],
        [32, -25, 26],
        [48, -18, 17],
        [65, -10, 14],
        [78, -2, 9],
      ]
      for (let [u, v, a] of lumps) {
        dot(u + 3, v + 9, a + 2, '#75c2f2')
        dot(u, v + 4, a + 2, '#b1e4fb')
        dot(u, v, a, '#e0f7ff')
        dot(u - 1, v - 3, a - 3, '#fffef4')
      }
      for (let i = 0; i < 98; i++) {
        let f = i * 2.312 + sd,
          dx = -65 + rand(f) * 135,
          r = 2 + F(rand(f + 1) * 8),
          dy = -43 * Math.exp(-(dx * dx) / 1300) - 3 + rand(f + 5) * 24
        if (i < 46) {
          dot(dx, dy, r + 1, '#bce6ff')
          dot(dx - 1, dy - 3, r, '#e7f9ff')
          if (i % 3) dot(dx - 1, dy - 5, r - 1, '#fffefa')
        } else oval(dx, dy + 10, r * 2, r, i % 2 ? '#bce6fa' : '#a5dcf9')
      }
      for (let i = 0; i < 24; i++)
        box(rand(i + sd) * 167 - 79, rand(i + 4) * 17 + 11, rand(i) * 26 + 4, 2, '#d3f3ff')
    },
    s,
  )
}
function skyline() {
  for (let i = 0; i < 300; i++) {
    const x = rand(i + 499) * 554,
      y = 132 - rand(i + 117) * 19,
      w = 2 + F(rand(i + 62) * 8)
    box(x, y, w, 140 - y, i % 2 ? '#78b5d8' : '#8ac7e1')
    box(x, y, 2, 137 - y, '#cef0ff')
  }
  for (let i = 0; i < 35; i++) {
    let x = 39 + i * 12 + rand(i) * 10,
      w = 5 + rand(i + 4) * 11,
      y = 128 - rand(i + 583) * 35 * (0.55 + 0.45 * C(i * 0.57))
    box(x, y, w, 140 - y, '#5892bd')
    box(x + 1, y + 1, w * 0.48, 139 - y, '#a1ddf7')
    box(x - 1, y, w + 1, 1, '#d1f8ff')
    if (i % 3) box(x + 2, y - 3, 2, 3, '#6ca4c4')
    for (let j = y + 2; j < 139; j += 3) box(x + 2, j, w - 4, 1, '#74b4d7')
  }
  for (const a of [80, 290, 425]) {
    line(a, 77, a, 120, '#5487b1')
    box(a - 1, 87, 3, 15, '#6096bb')
    for (let j = 0; j < 11; j++) {
      let w = R(3 + j * 0.48)
      box(a - w, 96 + j * 4, w * 2, 4, '#477eac')
      box(a - w, 96 + j * 4, w + 2, 3, '#94d8ec')
      box(a - w - 1, 96 + j * 4, w * 2 + 2, 1, '#dcfaff')
    }
  }
}
function skyDay(scroll = 0) {
  layer('air', 512, H, () => {
    grad(0, 147, ['#127ddd', '#319ffa', '#63c3fd', '#b5e8ff', '#f5feff'])
    for (let i = 0; i < 91; i++) {
      const x = rand(i) * 512,
        y = 50 + rand(i + 2) * 61
      box(x, y, 7 + rand(i + 7) * 21, 1, '#ffffff28')
    }
  })
  layer(
    'vapor',
    650,
    168,
    () => {
      puff(29, 99, 0.87, 1)
      puff(123, 104, 0.47, 2)
      puff(245, 91, 1.15, 3)
      puff(350, 114, 0.64, 4)
      puff(470, 87, 1.3, 5)
      puff(605, 120, 0.9, 6)
    },
    -R(T * 0.7 + scroll * 0.07),
    0,
  )
  layer(
    'ridge',
    570,
    152,
    () => {
      for (let j = 0; j < 2; j++)
        for (let x = 0; x < 570; x++) {
          let h =
            113 +
            15 * j +
            7 * C(x * 0.031 - j) +
            7 * S(x * 0.071 + j) +
            2 * C(x * 0.187) +
            rand(x) * 2
          box(x, h, 1, 145 - h, j ? '#80c6dc' : '#90d3eb')
        }
      skyline()
      for (let i = 0; i < 400; i++) {
        let x = rand(i) * 570
        oval(
          x,
          138 + rand(i + 34) * 5,
          3 + rand(i + 42) * 6,
          2 + rand(i + 20) * 5,
          ['#479d90', '#63bc99', '#39938d', '#79c46a'][i % 4],
        )
      }
    },
    -scroll * 0.16,
    0,
  )
  grad(142, 76, ['#b7f5f0', '#51d1ef', '#25aee0', '#1481c2'])
  for (let i = 0; i < 235; i++) {
    let x = mod(rand(i + 4) * 420 - scroll * 0.22 + 1.32 * T, 420) - 20,
      y = 143 + rand(i + 174) * 63
    box(x, y, 3 + rand(i) * 16, 1, i % 3 ? '#bafcfe9c' : '#dffaff')
    if (i % 19 === 0) shine(x, y, 1.2 + 1.2 * S(i + T * 4))
  }
  for (let i = 0; i < 5; i++) {
    let x = mod(T * 5.4 + 12 * i - scroll * 0.18 + 62, 429) - 17,
      y = 44 + Math.abs(i - 2) * 6 + 3 * S(T + i)
    let a = R(2 * S(5.5 * T + i) - 1)
    line(x - 3, y + a, x, y, '#2d5d81')
    line(x, y, x + 3, y + a, '#2d5d81')
  }
}
const leaves = [
  ['#113941', '#155447', '#236747', '#358655', '#67ac49', '#a3d657'],
  ['#134047', '#15574d', '#207863', '#339055', '#69b943', '#c2e954'],
  ['#21444a', '#206958', '#2d8656', '#59a84b', '#85c858', '#c9ed62'],
]
function crown(x, y, r, sd, k = 0, lit = 0) {
  let pal = leaves[k]
  oval(x, y, r, 0.72 * r, pal[0])
  for (let j = 0; j < 5; j++) {
    let rr = r * (1 - j * 0.108)
    let n = F(rr * 1.76)
    for (let i = 0; i < n; i++) {
      let h = i * 1.77 + 707 * sd + 409 * j,
        a = rand(h) * tau,
        b = Math.sqrt(rand(h + 1)),
        u = x + rr * b * C(a) - j * r * 0.055,
        v = y + 0.73 * rr * b * S(a) - j * r * 0.132,
        q = 2 + F(rand(h + 88) * r * 0.23)
      let id = Math.min(5, Math.max(0, j + lit - (u > x && i % 2 ? 1 : 0)))
      oval(u, v, q, q * 0.77, pal[id])
      for (let p = 0; p < 4; p++)
        box(
          u + rand(p + h) * q * 2 - q,
          v + rand(p + h + 4) * q * 2 - q,
          2 + rand(h + 6) * 3,
          2,
          pal[Math.min(id + 1, 5)],
        )
    }
  }
}
function trunk() {
  poly(
    [
      [365, -5],
      [412, 0],
      [395, 168],
      [420, 191],
      [364, 174],
      [300, 184],
      [342, 153],
      [346, 119],
      [335, 65],
      [299, 36],
      [248, 19],
      [248, 6],
      [314, 13],
      [348, 38],
    ],
    '#153939',
  )
  poly(
    [
      [355, 5],
      [388, 3],
      [381, 66],
      [368, 119],
      [378, 156],
      [390, 173],
      [365, 166],
      [325, 176],
      [353, 148],
      [351, 95],
      [341, 59],
      [289, 25],
      [321, 31],
      [350, 46],
    ],
    '#503f33',
  )
  for (let i = 0; i < 25; i++) {
    let x = 349 + rand(i + 17) * 38,
      y = 15 + rand(i + 81) * 36,
      d = rand(i + 7) * 45
    let p = [x, y],
      color = ['#785634', '#674b36', '#967344', '#735435', '#3a3b32', '#343830'][i % 6]
    for (let j = 0; j < 5; j++) {
      let q = [x + S(j + 2) * 4, y + 23 * j + d * 0.48]
      if (q[1] < 164) line(...p, ...q, color, 1 + (i % 3))
      p = q
    }
  }
  poly(
    [
      [352, 70],
      [358, 75],
      [360, 114],
      [350, 154],
      [320, 174],
      [345, 149],
      [354, 126],
    ],
    '#c49852',
  )
  for (let j = 0; j < 7; j++)
    line(350 + j * 5, 130, 296 + j * 16, 184, j % 2 ? '#475034' : '#364631', 3)
}
function boughs(shift = 0) {
  layer(
    'bough',
    452,
    H,
    () => {
      group(12, 0, trunk)
      for (let [j, x, y, r] of [
        [1, 333, 29, 45],
        [2, 384, 35, 50],
        [3, 278, 9, 41],
        [4, 238, 7, 28],
        [5, 321, -13, 52],
        [6, 399, -15, 53],
        [7, 207, -9, 29],
        [8, 426, 79, 40],
      ])
        crown(x, y, r, j, j % 2, -1)
      for (let i = 0; i < 122; i++) {
        let x = 186 + rand(i) * 251,
          y = rand(i + 99) * 27 + (x - 186) * 0.13
        box(x, y, 3 + rand(i + 57) * 4, 2, i % 2 ? '#316e47' : '#3d9253')
        if (i % 5 === 0) box(x - 1, y + 2, 3, 2, '#89c34c')
      }
      for (let i = 0; i < 15; i++) {
        const x = 200 + rand(i + 9) * 214
        poly(
          [
            [x, 0],
            [x + rand(i) * 12, 0],
            [x - 108, 196],
            [x - 145, 196],
          ],
          '#fffaac0a',
        )
      }
    },
    -8 - shift,
    0,
  )
}
function grass(seed = 0, amount = 0) {
  layer(
    'garden' + seed,
    620,
    H,
    () => {
      for (let x = 0; x < 620; x++) {
        const h = F((seed ? 160 : 167) + 12 * S(x * 0.016) - 7 * S(0.033 * x + 1) + rand(x) * 2)
        box(x, h, 1, H - h, '#8fcb46')
        box(x, h, 1, 2, '#d1ed63')
        box(x, h + 9 + S(x * 0.062) * 3, 1, 55, '#66b84e')
        box(x, h + 23 + S(x * 0.041) * 7, 1, 60, '#378c52')
      }
      for (let i = 0; i < 1700; i++) {
        let x = rand(i + 3) * 620,
          y = 184 + rand(i + 4) * 33,
          r = rand(i + 7) * 7 + 1
        if (y < 186 + 9 * S(x * 0.02)) continue
        box(
          x,
          y,
          r,
          1,
          ['#8ec648', '#348455', '#a3d64a', '#276d4d', '#3b9554', '#60ad43', '#207053'][i % 7],
        )
        if (i % 13 === 0) line(x, y, x + 1, y - 4, '#286443', 1)
        if (i % 16 === 0) {
          let col = ['#fe7052', '#fff8d5', '#ffcf34', '#f582ab'][F(i / 16) % 4]
          box(x - 1, y - 4, 4, 2, col)
          box(x, y - 5, 2, 4, col)
          box(x + 1, y - 4, 1, 1, gold)
        }
      }
      for (let i = 0; i < 8; i++)
        crown(rand(i) * 530 + 40, 179 + rand(i + 34) * 9, 9 + rand(i + 44) * 16, i + 77, 2, 0)
    },
    -amount,
    0,
  )
}
function garden(s = 0) {
  skyDay(72 + s)
  layer(
    'field',
    479,
    188,
    () => {
      for (let i = 0; i < 13; i++)
        crown(8 + i * 41, 158 + S(i) * 13, 16 + rand(i + 3) * 22, i + 33, 2, 0)
    },
    -s * 0.5,
    0,
  )
  grass(0, s)
  boughs(s * 0.39)
}
function drifting(q) {
  for (let j = 0; j < 20; j++) {
    let x = mod(124 + rand(j + 12) * 423 - T * (9 + rand(j) * 6) - q, 449) - 25,
      y = mod(rand(j) * 267 + T * (6 + rand(j) * 3), 232) - 10 + 6 * S(T * 3 + j)
    if (j % 4 === 0) shine(x, y, 1.45 + S(3 * T + j), '#fff9b1')
    else {
      box(x, y, 2 + S(j + T * 4) * 1.5, 1.5, j % 3 ? '#d7ed66' : '#ffc15f')
      box(x + 2, y - 1, 1, 1, '#ffffaa')
    }
  }
}
function wood(w = 430) {
  for (let j = 0; j < 8; j++) {
    let z = j * 10
    box(0, z, w, 10, '#82483c')
    box(0, z, w, 8, j % 2 ? '#dc8d49' : '#efa65c')
    box(0, z, w, 1, '#ffe298')
    for (let i = 0; i < 19; i++) {
      let h = rand(i * 3 + j + 44)
      box(
        rand(i + 68 * j) * w,
        z + 2 + F(rand(i + 8 * j) * 6),
        h * 23 + 3,
        1,
        i % 2 ? '#fbc679' : '#be733f',
      )
    }
  }
}
function cup(x, y) {
  group(x, y, () => {
    oval(0, 0, 17, 3, '#8f453d')
    edge(6, -17, 12, 12, '#cf8548', navy, 2, 3)
    edge(-11, -20, 23, 21, '#c7dade', navy, 1, 3)
    box(-9, -19, 14, 17, '#fff9e9')
    box(-7, -18, 2, 15, 'white')
    oval(0, -19, 10, 2, '#fffcee')
    oval(0, -19, 8, 1, '#7d4739')
    dot(-1, -10, 4, orange)
    box(-2, -12, 2, 2, cream)
    for (let j = 0; j < 3; j++) {
      let i = mod(T * 10 + j * 6, 18)
      box(-3 + 2 * S(T * 2 + j), -23 - i, 2, 3, '#fffdf4af')
    }
  })
}
function blooms(x, y, r = 1) {
  group(
    x,
    y,
    () => {
      for (let i = 0; i < 16; i++) {
        let u = rand(i + 5) * 65,
          v = rand(i + 2) * 15
        line(u, 13, u + 4 * S(i), v - 13, '#164845', 2)
        oval(u + 3, v - 3, 4, 2, '#549637')
        let col = ['#fdf4d9', '#ff704a', '#ffbc1c', '#ff829a'][i % 4]
        let f = u + 4 * S(i)
        dot(f, v - 12, 3, col)
        dot(f, v - 13, 1, '#fff7b5')
        box(f, v - 12, 2, 2, '#ed9132')
      }
    },
    r,
  )
}
