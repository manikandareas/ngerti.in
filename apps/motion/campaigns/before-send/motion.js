const cuts = times.slice(0, -1).map((_, i) => {
  const node = document.getElementById('cut' + i)
  const layers = Object.fromEntries(
    [...node.querySelectorAll('[data-k]')].map((el) => [el.dataset.k, el]),
  )
  return { node, layers }
})
let at = -1,
  layers
const clip = (x) => Math.min(1, Math.max(0, x)),
  ease = (x) => 1 - (1 - clip(x)) ** 3,
  sm = (x) => clip(x) ** 2 * (3 - 2 * clip(x))
const put = (n, tr = '', op = 1) => {
  const k = layers[n]
  if (k) {
    k.setAttribute('transform', tr)
    k.setAttribute('opacity', clip(op))
  }
}
const move = (n, x, y, o = 1) => put(n, 'translate(' + x + ' ' + y + ')', o)
const scale = (n, x, y, s, o = 1, a = 0, dx = 0, dy = 0) =>
  put(
    n,
    'translate(' +
      (x + dx) +
      ' ' +
      (y + dy) +
      ') rotate(' +
      a +
      ') scale(' +
      s +
      ') translate(' +
      -x +
      ' ' +
      -y +
      ')',
    o,
  )
function trace(name, x) {
  const k = layers[name]
  for (const path of k.querySelectorAll('path')) {
    if (!path._length) path._length = path.getTotalLength()
    const len = path._length
    path.style.strokeDasharray = len + ' ' + (len + 1)
    path.style.strokeDashoffset = len * (1 - clip(x))
  }
}

function paint(time) {
  const i = Math.min(
    11,
    times.findLastIndex((n) => n <= time),
  )
  if (i !== at) {
    if (at >= 0) cuts[at].node.setAttribute('visibility', 'hidden')
    cuts[i].node.setAttribute('visibility', 'visible')
    layers = cuts[i].layers
    at = i
  }
  const d = times[i + 1] - times[i],
    s = time - times[i],
    q = s / d
  const r = (a, b) => clip((s - a) / (b - a)),
    e = (a, b) => ease(r(a, b)),
    m = (a, b) => sm(r(a, b))
  const enter = (n, a, b, dx = 0, dy = 46) => {
    let u = e(a, b)
    move(n, dx * (1 - u), dy * (1 - u), r(a, a + 0.13))
  }
  const pop = (n, a, b, x, y) => {
    let h = r(a, b)
    scale(
      n,
      x,
      y,
      0.38 + 0.62 * ease(h) + 0.1 * Math.sin(2 * Math.PI * h) * Math.sin(Math.PI * h),
      r(a, a + 0.1),
    )
  }

  const glint = (name, start, x, y) => {
    const h = r(start, start + 0.45)
    scale(name, x, y, Math.sin(h * Math.PI) ** 0.7, 1 - h * h, -24 + 50 * h)
  }
  switch (i) {
    case 0:
    case 11:
      animateBao(i === 11, s, r, m, e, pop)
      break
    case 1: {
      const a = r(0.02, 3.18)

      enter('paste', 0.47, 0.97, 250, 0)
      trace('strand', a)
      const pt = layers.strand.querySelector('path')
      const loc = pt.getPointAtLength(pt._length * Math.min(0.612, a))
      move(
        'ptr',
        a > 0.612 ? (loc.x - 449) * (1 - m(2, 2.9)) + Math.sin(s * 17) * 3 : loc.x - 449,
        a > 0.612 ? (loc.y - 228) * (1 - m(2, 2.9)) + Math.sin(s * 8) * 8 : loc.y - 228,
      )
      const uncoil = m(3.49, 3.99)
      const shrink = 1 - uncoil
      scale('copy', 140, 150, 1 + 0.035 * q, shrink, 0, -74 * uncoil, -35 * uncoil)
      if (s < 0.55) enter('copy', -0.05, 0.55, -156, 0)
      if (s > 0.97) scale('paste', 797, 338, 1 + 0.022 * q, shrink, 0, 94 * uncoil, 32 * uncoil)
      move('ghost', -93 + 136 * q, 0, shrink * 0.8)
      move('keys', 0, 11 * (1 - e(0.44, 1.2)), r(0.49, 0.66) * shrink)
      layers.ptr.setAttribute('opacity', shrink)
      layers.strand.setAttribute(
        'transform',
        'translate(0 ' + 423 * uncoil + ') scale(1 ' + Math.max(0.001, shrink) + ')',
      )
      layers.strand.setAttribute('opacity', 1 - m(3.77, 3.98))
      put('thread', '', m(3.73, 3.99))
      move('traveller', -22 + 52 * m(3.85, 4), 0, m(3.76, 3.93))
      break
    }
    case 2: {
      enter('first', 0, 0.49, 0, 37)
      enter('second', 0.12, 0.64, 0, 48)
      enter('brief', 0.57, 1.13, 0, 22)
      pop('milo', 0.43, 0.94, 810, 303)
      glint('spark', 0.32, 810, 244)
      const follow = m(0, 2.83)
      const u = (30 + 1010 * follow) / 1020
      const line = layers.under.querySelector('path')
      line.setAttribute(
        'd',
        'M-20 422 H306 C407 422 364 ' +
          (422 - 55 * follow) +
          ' 460 ' +
          (422 - 55 * follow) +
          'H980',
      )
      const pos = line.getPointAtLength(line.getTotalLength() * u)
      move('travel', pos.x - 630, pos.y - 367)
      const dow = layers.weekday.querySelector('text')
      dow.textContent =
        s < 3.07
          ? 'MON   09:00'
          : s < 3.29
            ? 'TUE   09:00'
            : s < 3.52
              ? 'WED   09:00'
              : 'THU   09:14'
      move('weekday', 0, -8 * Math.sin(Math.PI * r(3.07, 3.74) * 3))
      if (s >= 0.94)
        scale(
          'milo',
          800,
          290,
          1 + 0.055 * Math.sin(Math.PI * r(2.1, 2.48)),
          1,
          0,
          0,
          -10 * Math.sin(Math.PI * r(1.7, 2.53)),
        )
      scale('instruction', 480, 270, 1 + 0.02 * q, 1 - m(3.71, 4), 0, -129 * m(3.68, 4))
      move('incoming', -178 * (1 - r(3.76, 4)), 0, r(3.76, 3.95))

      break
    }
    case 3: {
      const u = 1 - (1 - r(0, 1.25)) ** 1.52
      scale(
        'plane',
        755,
        123,
        0.61 + 0.39 * u,
        1,
        -16 * Math.sin(u * Math.PI),
        -720 * (1 - u) + 21 * q,
        78 * Math.sin(u * Math.PI) - 6 * Math.sin(2 * q * Math.PI),
      )
      move('trail', -850 * (1 - u) + 17 * q, 0, u)
      enter('letter', 0.47, 1.07, 0, 37)
      pop('focus', 1.46, 1.91, 196, 392)
      enter('minutes', 1.58, 2.05, 64, 0)
      const punch = Math.sin(Math.PI * r(2.5, 3.18))
      if (s > 1.91) scale('focus', 196, 395, 1 + 0.075 * punch)
      glint('flash', 2.59, 65, 390)
      const join = m(3.64, 4)
      scale('note', 475, 352, 1 + q * 0.032 + 0.026 * m(2.4, 2.8), 1 - m(3.71, 4), 0, 0, -64 * join)
      scale('seam', 115, 405, 0.97 - 0.28 * join, r(3.66, 3.81), 0, -20 + 103 * join, -269 * join)
      break
    }
    case 4: {
      const msg = layers.asking.querySelector('text')
      if (!msg._full) msg._full = msg.textContent
      msg.textContent = msg._full.slice(0, Math.floor(5 + (msg._full.length - 5) * r(0, 1.04)))
      move('caret', msg.getComputedTextLength() - 694, 0, s < 0.75 || s % 0.64 < 0.36 ? 1 : 0)
      enter('key', 0.1, 0.65, 0, 140)
      glint('click', 0.99, 729, 271)
      scale('scene', 495, 444, 1 + 0.04 * q + 12 * r(1.85, 2.5) ** 4, 1, 0, 0, -110 * m(2.14, 2.5))
      break
    }
    case 5: {
      scale('far', 480, 270, 1 + 0.075 * q, 1, 0, 19 - 44 * q)
      scale('near', 480, 300, 1 + 0.1 * q, 1, 0, 64 - 115 * q, 8 - 14 * q)
      const dive = 1 - e(0, 0.48)
      scale(
        'scene',
        489,
        374,
        1 + 7.2 * dive + 0.42 * (1 - e(0, 1.1)),
        1,
        10 * dive,
        0,
        -104 * dive,
      )
      move('mail', -115 + 228 * q, -10 * Math.sin(6 * q))
      ;['Pip', 'Nori', 'Milo'].forEach((n, j) => move(n, 0, -9 * Math.abs(Math.sin(6 * q + j))))
      const way = layers.track.querySelectorAll('path')[1]
      if (way) {
        const xy = way.getPointAtLength(way.getTotalLength() * (0.04 + 0.93 * clip(q * 1.15)))
        move('parcel', xy.x - 493, xy.y - 371)
      }
      const turn = layers.turn,
        rail = turn.querySelector('path')
      const z = m(1.94, 2.5)
      put('turn', '', m(1.92, 2.12))
      if (z > 0) {
        if (!turn.pts) {
          const total = way.getTotalLength()
          turn.pts = Array.from({ length: 125 }, (_, i) => way.getPointAtLength((total * i) / 124))
        }
        rail.setAttribute('stroke-width', 22 - 13 * z)
        rail.setAttribute(
          'd',
          turn.pts
            .map((p, i) => {
              const a = (1 - i / 124) * Math.PI * 2
              const x = p.x * (1 - z) + z * (567 + Math.sin(a) * 243),
                y = p.y * (1 - z) + z * (283 - Math.cos(a) * 243)
              return (i === 0 ? 'M' : 'L') + x + ' ' + y
            })
            .join(' '),
        )
      }
      break
    }
    case 6: {
      const u = m(0.31, 1.74)
      glint('glint', 1.68, 776, 144)
      for (const name of ['num', 'ticks', 'needle']) put(name, '', m(0, 0.25))
      const arc = layers.arc.querySelector('path')
      arc.setAttribute(
        'd',
        'M0 -243 A243 243 0 ' +
          (u < 0.6 ? 1 : 0) +
          ' 1 ' +
          243 * Math.sin(((359.992 - 299.992 * u) * Math.PI) / 180) +
          ' ' +
          -243 * Math.cos(((359.992 - 299.992 * u) * Math.PI) / 180),
      )
      put('needle', 'rotate(' + 300 * (1 - u) + ')', m(0, 0.25))
      layers.arc.querySelector('rect').setAttribute('transform', 'rotate(' + 300 * (1 - u) + ')')
      const val = layers.num.querySelector('text')
      val.textContent = Math.round(12 - u * 10)
      val.setAttribute('text-anchor', 'end')
      val.setAttribute('x', val.textContent.length === 2 ? 583 : 559)
      layers.num
        .querySelectorAll('text')[1]
        .setAttribute('x', val.textContent.length === 2 ? 602 : 578)
      enter('pip', 0.02, 0.52, -90, 0)
      const zoom = m(2.69, 3)
      scale('face', 745, 167, 1 + 0.2 * zoom, 1 - zoom, 0, 100 * zoom, -25 * zoom)
      scale('hand', 702, 205, 1, m(2.65, 2.77), 30 * zoom, -653 * zoom, -128 * zoom)
      break
    }
    case 7: {
      enter('edit', -0.12, 0.3, 32, 0)
      trace('edit', 0.1 + 0.9 * r(0, 0.68))
      enter('headline', 0.49, 1.02, 0, 48)
      enter('saved', 0.77, 1.19, 0, 38)
      const stroke = m(1.13, 2.12)
      trace('draw', stroke)
      const sk = layers.draw.querySelector('path')
      const pt = sk.getPointAtLength(stroke * sk._length)
      const lift = m(2.12, 2.41)
      scale(
        'pen',
        672,
        452,
        1,
        r(1, 1.17),
        56 * (1 - lift) - 5 * Math.sin(5 * stroke),
        (pt.x - 672) * (1 - lift),
        (pt.y - 452) * (1 - lift) - 62 * Math.sin(Math.PI * lift),
      )
      const hop = m(0.13, 0.78)
      scale(
        'writer',
        795,
        409,
        0.8 + 0.2 * hop,
        r(0.12, 0.4),
        -7 * Math.sin(5 * hop),
        203 * (1 - hop),
        -17 * Math.sin(Math.PI * hop),
      )
      const sweep = m(2.63, 3)
      scale('copyMain', 471, 398, 1 + 0.02 * q, 1 - m(2.67, 2.97), 0, 0, -70 * sweep)
      scale('draw', 59, 447, 1 - 0.42 * sweep, 1, -90 * sweep, 436 * sweep, -73 * sweep)
      break
    }
    case 8: {
      for (let j = 0; j < 24; j++) {
        const u = e(0.012 * j, 0.65 + 0.012 * j),
          v = m(1.05, 1.86)
        put(
          'rib' + j,
          'rotate(' +
            ((-71 + j * 6.03) * (u - 1) * 0.95 +
              v * ((Math.floor(j / 8) - 1) * 34 - (-71 + j * 6.03))) +
            ')',
          j % 8 === 7 ? 1 : 1 - v,
        )
      }
      enter('from', 0.01, 0.54, -52, 0)
      pop('to', 1.1, 1.59, 833, 379)
      enter('notes', 1.24, 1.85, 0, 25)
      pop('milo', 0.01, 0.39, 495, 350)
      glint('glint', 1.42, 871, 293)
      if (s > 0.39) move('milo', 0, -20 * Math.sin(Math.PI * r(1.18, 1.72)))
      const join = m(2.15, 2.5)
      scale('paper', 490, 388, 1 - 0.07 * join, 1 - m(2.14, 2.45), 0, 0, -38 * join)
      if (s > 2.15)
        scale(
          'milo',
          492,
          336,
          1 - (1 - 124 / 182) * join,
          1,
          -6 * Math.sin(Math.PI * join),
          -378 * join,
          -173 * join - 68 * Math.sin(Math.PI * join),
        )
      break
    }
    case 9: {
      enter('clock', 0, 0.35, 0, -12)
      enter('message', 0.14, 0.78, 0, -100)
      trace('mark', r(0.63, 1.27))
      scale('stamp', 346, 136, 1 + 0.13 * Math.sin(Math.PI * r(0.76, 1.39)))
      put('caret', '', s % 0.72 < 0.42 ? 1 : 0)
      scale('scene', 369, 138, 1 + 0.11 * m(1.26, 2.8) - 0.11 * m(3.25, 4.1))
      move('draft', 0, 54 * m(3.85, 4.26), 1 - m(3.85, 4.24))
      const hit = m(3.63, 4.22)
      glint('click', 4.19, 362, 314)
      scale(
        'mouse',
        363,
        320,
        1 - 0.21 * Math.sin(Math.PI * r(4.24, 4.44)),
        r(3.65, 3.9),
        0,
        (1 - hit) * 458,
        (1 - hit) * 154,
      )
      break
    }
    case 10: {
      const punch = Math.sin(r(1.36, 1.65) * Math.PI)
      const k = m(1.51, 1.89)
      scale('launch', 480, 270, 0.9 + 0.17 * e(0, 1.35) + 0.24 * k, 1, 0, 0, 682 * k)
      scale('press', 480, 256, 1 - 0.047 * punch, 1, 0, 0, 32 * punch - 84 * (1 - e(0, 0.34)))
      move('stage', 0, -35 * (1 - k), m(1.67, 1.89))
      move('aud', 0, 65 * (1 - k), m(1.73, 1.95))
      scale('speaker', 130, 430, 1, 1, 0, -55 * (1 - e(1.58, 2.05)))
      const u = e(1.63, 2.11)
      scale('outcome', 511, 317, 0.7 + 0.3 * u, r(1.71, 1.94))
      enter('arrow', 1.9, 2.21, -50, 0)
      pop('result', 2.03, 2.4, 717, 271)
      const release = m(3.5, 3.97)
      const flight = r(3.68, 4) ** 1.65
      scale('scene', 512, 250, 1 + 0.04 * q)
      for (const n of ['outcome', 'aud', 'stage'])
        layers[n].setAttribute('opacity', Number(layers[n].getAttribute('opacity')) * (1 - release))
      move('lastPixel', 479 * flight, -43 * Math.sin(flight * Math.PI), r(3.57, 3.78))
      break
    }
  }
}

// A property tween also runs on the renderer's event-suppressed seeks.
let current = 0
const playhead = {
  get seconds() {
    return current
  },
  set seconds(value) {
    current = value
    paint(value)
  },
}
paint(0)
const tl = gsap.timeline({ paused: true })
tl.to(playhead, { seconds: 38, duration: 38, ease: 'none' }, 0)
return tl
