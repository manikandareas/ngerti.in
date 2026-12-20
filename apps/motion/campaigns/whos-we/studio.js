const imgs = {}
const ready = Promise.all([
  document.fonts.ready,
  ...Object.entries(plates).map(async ([k, src]) => {
    const im = (imgs[k] = new Image())
    im.src = src
    await im.decode()
  }),
])
function shot(
  k,
  x,
  y,
  w,
  h,
  sx = 0,
  sy = 0,
  sw = imgs[k].naturalWidth,
  sh = imgs[k].naturalHeight,
) {
  c.save()
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = 'high'
  c.drawImage(imgs[k], sx, sy, sw, sh, x, y, w, h)
  c.restore()
}
function round(x, y, w, h, r, color) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = color
  c.fill()
}
function fade(v, f) {
  c.save()
  c.globalAlpha *= clamp(v)
  if (c.globalAlpha > 0) f()
  c.restore()
}
function tileWipe(amount, fn, axis = 0, size = 5) {
  if (amount <= 0) return
  if (amount >= 1) return fn()
  c.save()
  c.beginPath()
  const b = amount * 1.4 - 0.2
  for (let y = 0; y < H; y += size)
    for (let x = 0; x < W; x += size) {
      let k = axis === 0 ? 1 - y / H : axis === 1 ? 1 - x / W : axis === 2 ? x / W : y / H
      let jitter = rand(x * 7 + y * 35) * 0.21 + rand(y * 8 + x) * 0.14 - 0.175
      if (k + jitter < b) c.rect(x, y, size + 0.02, size + 0.02)
    }
  c.clip()
  fn()
  c.restore()
}
function sticker(k, x, y, s, r = 0) {
  group(
    x,
    y,
    () => {
      rect(-s / 2 - 2, -s / 2 - 2, s + 4, s + 4, '#fefcf6', 3)
      shot(k, -s / 2, -s / 2, s, s)
    },
    1,
    r,
  )
}
function bench() {
  box(0, 131, 410, 6, '#53394a')
  box(0, 129, 410, 3, '#ffd581')
  for (let x = 6; x < 380; x += 59) {
    box(x, 135, 4, 44, '#774640')
    box(x, 135, 1, 44, '#ffce72')
    line(x - 1, 135, x + 58, 167, '#733c38', 2)
    line(x + 59, 135, x + 5, 167, '#ad6542', 2)
  }
}
function person(bob, smile, jaw) {
  const deep = '#172c47',
    hair = '#243850',
    lit = '#43536a',
    skin = '#ffa463',
    light = '#ffd097',
    skinD = '#c96743'
  // shoulders, folds of the jacket and the neck
  poly(
    [
      [-61, 112],
      [-52, 63],
      [-42, 46],
      [-14, 33],
      [11, 27],
      [37, 42],
      [58, 78],
      [63, 116],
    ],
    deep,
  )
  poly(
    [
      [-55, 110],
      [-48, 65],
      [-39, 49],
      [-9, 35],
      [14, 34],
      [34, 45],
      [53, 78],
      [57, 114],
    ],
    '#c85131',
  )
  poly(
    [
      [-35, 108],
      [-30, 61],
      [-43, 52],
      [0, 33],
      [30, 43],
      [39, 61],
      [56, 95],
      [19, 106],
    ],
    '#ff852e',
  )
  poly(
    [
      [9, 46],
      [26, 46],
      [45, 70],
      [49, 85],
      [29, 67],
    ],
    '#ffa845',
  )
  poly(
    [
      [14, 51],
      [24, 53],
      [38, 74],
      [15, 66],
      [-5, 72],
    ],
    '#ed6931',
  )
  poly(
    [
      [-49, 44],
      [-30, 32],
      [3, 32],
      [28, 42],
      [23, 54],
      [-11, 61],
      [-38, 55],
    ],
    deep,
  )
  poly(
    [
      [-44, 44],
      [-28, 35],
      [1, 35],
      [23, 43],
      [17, 49],
      [-11, 56],
      [-35, 52],
    ],
    '#ff952e',
  )
  poly(
    [
      [-41, 45],
      [-20, 38],
      [0, 40],
      [20, 44],
      [16, 48],
      [-13, 53],
      [-31, 50],
    ],
    '#ffc353',
  )
  poly(
    [
      [-24, 18],
      [13, 18],
      [10, 38],
      [22, 47],
      [-4, 46],
      [-19, 39],
    ],
    skinD,
  )
  group(0, bob, () => {
    poly(
      [
        [-25, -34],
        [23, -34],
        [36, -17],
        [39, 2],
        [47, 11],
        [46, 15],
        [39, 16],
        [35, 31],
        [30, 36],
        [11, 36],
        [-7, 28],
        [-19, 19],
      ],
      deep,
    )
    poly(
      [
        [-20, -30],
        [23, -30],
        [33, -18],
        [36, 3],
        [44, 11],
        [44, 13],
        [36, 14],
        [33, 30],
        [29, 33],
        [13, 33],
        [-9, 25],
        [-16, 6],
      ],
      skin,
    )
    poly(
      [
        [19, -25],
        [33, -15],
        [36, 3],
        [44, 11],
        [44, 13],
        [36, 14],
        [33, 29],
        [24, 30],
        [21, 13],
      ],
      light,
    )
    rect(23, 12, 10, 4, '#f98a5a', 2)
    if (smile) {
      line(24, 5, 27, 2, deep, 2)
      line(28, 2, 31, 5, deep, 2)
      line(32, 21, 36, 19, deep, 1)
      line(29, 20, 32, 21, deep)
    } else {
      box(28, 1, 3, 7, deep)
      box(29, 1, 1, 2, 'white')
      line(31, 21, 35, 21, deep, 1)
    }
    if (jaw) {
      rect(30, 19, 7, jaw + 2, deep, 1)
      if (jaw >= 2) box(31, 20 + jaw, 3, 1, '#ff8975')
      if (smile) box(31, 20, 4, 1, '#fff8ea')
    }
    line(24, -4, 31, -6, deep, 2)
    let p = [
      [-40, 14],
      [-48, 5],
      [-41, 3],
      [-48, -13],
      [-42, -11],
      [-41, -32],
      [-30, -43],
      [-34, -48],
      [-13, -48],
      [-9, -56],
      [1, -51],
      [15, -55],
      [13, -49],
      [24, -48],
      [37, -40],
      [35, -35],
      [45, -29],
      [40, -19],
      [30, -14],
      [24, -18],
      [25, -11],
      [16, -14],
      [14, 0],
      [8, 7],
      [3, 18],
      [-6, 13],
      [-11, 30],
      [-20, 24],
      [-26, 32],
      [-29, 24],
      [-39, 24],
      [-36, 18],
      [-44, 19],
    ]
    poly(p, deep)
    poly(
      [
        [-37, -13],
        [-38, -29],
        [-27, -39],
        [-6, -46],
        [19, -45],
        [35, -37],
        [31, -34],
        [40, -28],
        [30, -22],
        [10, -24],
        [-1, -3],
        [-21, 9],
      ],
      hair,
    )
    poly(
      [
        [-37, -27],
        [-21, -41],
        [0, -45],
        [28, -42],
        [33, -37],
        [17, -38],
        [6, -30],
        [-9, -29],
        [-15, -20],
        [-25, -24],
      ],
      lit,
    )
    poly(
      [
        [-11, -47],
        [14, -50],
        [8, -45],
        [25, -46],
        [37, -39],
        [33, -36],
        [25, -41],
        [6, -40],
      ],
      '#a0735e',
    )
    // headphones
    for (let j = 0; j < 43; j++) {
      const a = (j / 42) * pi * 0.51
      box(-34 + 31 * C(a), -44 * S(a), 7, 5, deep)
      box(-33 + 31 * C(a), -44 * S(a) - 2, 5, 5, '#f8e1aa')
    }
    edge(-20, -13, 28, 36, '#f8ecd7', deep, 3, 8)
    rect(-17, -7, 18, 26, '#c2ada1', 6)
    oval(-8, 4, 7, 10, '#fff3d9')
    box(-10, 0, 5, 8, orange)
    box(-12, 1, 9, 4, orange)
    line(-6, 21, 5, 30, deep, 2)
    line(5, 30, 26, 30, deep, 2)
    rect(21, 27, 10, 6, deep, 2)
  })
}
function laptop(x, y, scale, k = 'assign') {
  group(
    x,
    y,
    () => {
      oval(-3, 7, 91, 7, '#9b4d34')
      edge(-73, -92, 146, 94, '#51647a', '#1d3348', 3, 5)
      box(-70, -89, 139, 86, '#1f3047')
      box(-67, -86, 134, 83, 'white')
      laptopScreen()
      poly(
        [
          [-73, 0],
          [73, 0],
          [83, 15],
          [-90, 15],
        ],
        '#132b41',
      )
      poly(
        [
          [-71, 0],
          [71, 0],
          [80, 11],
          [-85, 11],
        ],
        '#b2c7ce',
      )
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 18; i++) box(-67 + 7 * i - j, 1 + j * 2, 6, 1, '#35455b')
      box(-23, 7, 40, 3, '#849cac')
      box(-88, 12, 169, 1, '#effaf6')
    },
    scale,
  )
}
function founder(t, last = false) {
  let z = last ? 1.06 - 0.06 * m(t, 35.25, 36.39) : 1.32 - 0.32 * m(t, 6.65, 8.43)
  let enter = last ? 0 : m(t, 11.04, 11.73),
    smile = t > 10.14
  let scale = mix(z, 2.88, enter)
  c.save()
  c.translate(192, 108)
  c.scale(scale, scale)
  c.translate(-mix(192, 237, enter), -mix(108, 131, enter))
  garden(15 + 16 * (z - 1))
  bench()
  box(288, 146, 96, 5, '#7e4235')
  box(289, 148, 6, 27, '#47323f')
  box(365, 148, 6, 27, '#47323f')
  box(288, 142, 96, 5, '#f5b653')
  box(288, 141, 96, 2, '#ffde86')
  group(0, 160, wood)
  cup(334, 168)
  blooms(358, 168, 0.8)
  laptop(237, 172, 1)
  box(289, 188, 40, 11, navy)
  box(290, 189, 37, 8, '#25435d')
  box(296, 192, 7, 2, '#47d482')
  box(315, 192, 7, 2, '#fc6960')
  group(
    85,
    98 + S(t * 3),
    () => {
      let j = R(S(4 * t) * 1.3)
      const jaw = poses[R(t * 60)] || 0
      layer(
        'person' + j + smile + jaw,
        136,
        184,
        () => group(64, 64, () => person(j, smile, jaw)),
        -64,
        -64,
      )
    },
    1.42,
  )
  layer('sleeve', 194, 210, () => {
    poly(
      [
        [113, 182],
        [139, 165],
        [162, 170],
        [175, 169],
        [181, 173],
        [186, 181],
        [172, 183],
        [121, 189],
      ],
      '#172c47',
    )
    poly(
      [
        [116, 182],
        [140, 168],
        [159, 172],
        [174, 171],
        [182, 179],
        [143, 180],
      ],
      '#ffbd7b',
    )
    poly(
      [
        [74, 182],
        [87, 151],
        [111, 155],
        [128, 167],
        [150, 165],
        [157, 185],
        [132, 196],
        [93, 205],
      ],
      '#172d47',
    )
    poly(
      [
        [76, 181],
        [91, 156],
        [110, 159],
        [128, 170],
        [148, 169],
        [151, 183],
        [129, 192],
        [96, 201],
      ],
      '#ff852e',
    )
    line(113, 161, 125, 172, '#ffc969', 3)
    line(125, 172, 145, 171, '#ffbd47', 3)
    line(145, 171, 150, 183, '#c34e2c', 2)
  })
  if (last) {
    const projection = c.getTransform()
    front(() => {
      c.setTransform(projection)
      for (let [j, name] of ['Milo', 'Pip', 'Nori'].entries()) {
        let u = m(t, 35.28 + j * 0.28, 35.56 + j * 0.28)
        if (u > 0) {
          let x = 245 + (j - 1) * 45 * u,
            y = 131 + 40 * u - 46 * S(pi * u)
          oval(x, 184, 17 * u, 3 * u, '#ac583b')
          group(x, y, () => buddy(name, 0, 0, 1), 0.4 + 0.86 * u)
          burst(x, y, (t - 35.56 - 0.28 * j) * 2.6, gold, 7, 24)
        }
      }
    })
  }
  drifting(45)
  c.restore()
}
function workstation(x, y, w, k, angle = 0) {
  group(x, y, () => {
    edge(-w / 2, -w * 0.64, w, w * 0.63, '#f9faf1', '#16304b', 2, 4)
    box(-w / 2 + 3, -w * 0.63 + 2, w - 6, w * 0.51, '#dfe7e6')
    box(-w / 2 + 3, -w * 0.63 + 3, w - 6, w * 0.49, '#fffef1')
    box(-w / 2 - 4, -4, w + 8, 5, '#24354d')
    box(-w / 2 - 2, -4, w + 4, 2, '#bfdbd5')
    box(-w / 2 + 7, -w * 0.57, 17, 1, '#dce5df')
    box(-w / 2 + 7, -w * 0.57 + 3, 9, 1, '#dce5df')
    sticker(k, k === 'Codex' ? w * 0.3 : -w * 0.28, -w * 0.255, k === 'Codex' ? 9 : 12, angle)
  })
}
function studio(t) {
  const jump = t >= 23
  let move = m(t, 16, 19)
  let zoom = 1.11 - 0.11 * S(pi * move) + 1.23 * m(t, 18.32, 19.18)
  let fx = mix(205, 97, m(t, 17.95, 19.08)),
    fy = mix(108, 147, m(t, 18.35, 19.12))
  c.save()
  c.translate(192, 108)
  c.scale(zoom, zoom)
  c.translate(-fx, -fy)
  garden(22 * move)
  bench()
  // Sunlit signal cable, string of lights
  for (let i = 0; i < 364; i++) {
    const v = 14 + 0.26 * i - 0.00082 * i * i
    box(i, v, 1, 1, '#183a46')
    if (i % 27 === 11) {
      box(i, v, 1, 5, '#253949')
      dot(i, v + 6, 3, '#ee9f32')
      dot(i, v + 5, 2, '#fff795')
      box(i, v + 4, 1, 2, 'white')
    }
  }
  group(0, 152, wood)
  // Secondary handheld and tower at the edge of the bench
  edge(325, 87, 38, 72, '#798c8c', navy, 2, 4)
  box(329, 92, 30, 65, '#b3c5c5')
  for (let j = 0; j < 4; j++) box(333, 98 + j * 4, 21, 2, '#435367')
  rect(331, 124, 26, 25, '#efefdf')
  sticker('OpenCode', 344, 136, 14, -0.05)
  box(334, 117, 3, 2, '#44e4af')
  edge(177, 155, 34, 38, '#ffc633', navy, 2, 4)
  edge(181, 159, 26, 21, '#f7f5db', navy, 1, 2)
  sticker('Pi', 194, 169, 13, 0.04)
  box(185, 182, 2, 7, navy)
  box(182, 185, 8, 2, navy)
  dot(203, 185, 2, red)
  let ax = 190
  shine(190, 81, 5 + S(t * 6), orange)
  shine(190, 81, 3, '#fff')
  for (let [i, x, y] of [
    [0, 190, 119],
    [1, 88, 109],
    [2, 298, 111],
  ]) {
    const u = jump ? 1 : back(t, 16.05 + i * 0.23, 16.59 + i * 0.23)
    let yy = y + 2 * S(T * 4 + i) - (i === 1 ? 4 : 0)
    if (i > 0) {
      let f = e(t, 16.21 + 0.22 * i, 17.02 + 0.22 * i)
      for (let j = 0; j <= F(70 * f); j++) {
        const l = j / 70,
          bx = mix(ax, x, l),
          by = 82 - 21 * S(l * pi) - l * 6
        if (j % 6 < 4) {
          box(bx - 1, by - 1, 3, 3, '#de6d31')
          box(bx, by - 1, 2, 2, '#ffce52')
        }
        if (j === F(f * 70) && f < 1) shine(bx, by, 5)
      }
      let f2 = mod((t - 16.32) * 0.71 + (i === 1 ? 0.38 : 0.58), 1)
      if (t > 16.41 + i * 0.23) {
        let a = Math.min(f2, f)
        let u = mix(ax, x, a),
          v = 82 - 21 * S(a * pi) - a * 6
        if (i === 1) {
          edge(u - 7, v - 7, 14, 14, '#e6fff5', '#13684d', 1, 2)
          for (let h = 0; h < 3; h++) box(u - 5, v - 4 + 3 * h, 10, 2, '#4aa77b')
          box(u - 2, v - 4, 1, 8, '#e6fff5')
        } else mail(u, v, 0.24, 0.06)
      }
    }
    oval(x, 154, 35, 5, '#a45936')
    if (u > 0)
      group(
        x,
        yy + 30 - 30 * u,
        () => {
          buddy(['Milo', 'Pip', 'Nori'][i], 0, 0, 2)
          if (i === 1 && u > 0.98) {
            let f = Math.max(0, C(t * 7))
            shine(2, -24, 2 + 3 * f, '#ff5140')
            shine(2, -24, 1.8 * f, '#fffdd0')
          }
        },
        u,
      )
    burst(x, yy, (t - 16.32 - i * 0.23) * 1.79, light, 8, 38)
  }
  workstation(91, 175, 73, 'ClaudeCode', -0.18)
  workstation(284, 175, 75, 'Codex', 0.12)
  cup(150, 174)
  group(232, 177, () => mail(0, 0, 0.43, -0.17))
  blooms(0, 173, 0.9)
  blooms(334, 178, 1)
  layer('leavesfront', 401, H, () => {
    crown(5, 13, 38, 24, 0, -1)
    crown(20, -4, 36, 59, 2, 0)
    crown(-12, 72, 36, 18, 0, -1)
    crown(3, 212, 36, 89, 1, -1)
    crown(387, 211, 48, 9, 2, -1)
  })
  drifting(80 * move)
  c.restore()
}
