function bao(t, closing) {
  const [pal, rows] = cast.Bao
  const asleep = (t > 0.42 && t < 0.49) || (t > 0.76 && t < 0.84) || (t > 1.98 && t < 2.06)
  const grin = closing && t > 0.82
  const look = closing ? 0 : t < 0.65 ? -1 : t < 1.1 ? 0 : 1
  const ink = pal[7],
    pink = pal[8]
  const sway = R(S(t * 13) * 1.5 * (1 - 0.6 * at(t, 0.8, 2)))
  // Sprout tips swing as the head settles. Each pose reuses Bao's original silhouette.
  for (let j = 1; j < 29; j++) {
    const off = j < 7 ? R(((7 - j) / 5) * sway) : 0
    for (let i = 0; i < 32; i++) {
      let ch = rows[j][i]
      if (ch === '.') continue
      if (j >= 14 && j < 18 && i >= 9 && i <= 22) ch = '5'
      box(
        i - 16 + off,
        j - 16 + (j >= 25 ? R(S(t * 11 + i * 0.4) * 0.5) : 0),
        1,
        1,
        pal[parseInt(ch, 16)],
      )
    }
  }
  for (let i = 0; i < 2; i++) {
    const x = i ? 4 + look : -5 + look
    box(x - 1, 1, 3, 1, pink)
    if (asleep) {
      box(x - 1, -1, 3, 1, ink)
    } else if (grin || (!closing && t > 0.54 && t < 0.8)) {
      box(x, -3, 1, 1, ink)
      box(x - 1, -2, 1, 1, ink)
      box(x + 1, -2, 1, 1, ink)
    } else if (!closing && t > 0.85 && t < 1.09 && i === 1) {
      box(x - 1, -3, 1, 1, ink)
      box(x, -2, 1, 1, ink)
      box(x - 1, -1, 1, 1, ink)
    } else {
      box(x - 1, -3, 2, 3, ink)
      box(x - 1, -3, 1, 1, 'white')
    }
  }
  if (grin) {
    box(-2, 0, 4, 2, ink)
    box(-1, 2, 2, 1, ink)
    box(-1, 1, 2, 1, '#ff7674')
  } else if ((!closing && t > 1.08) || (closing && t < 0.65)) box(-1 + look, 0, 2, 2, ink)
  else {
    box(-2, -1, 1, 1, ink)
    box(-1, 0, 2, 1, ink)
    box(1, -1, 1, 1, ink)
  }
}
// A film can bring its own lettering. The pixel that flies off belongs to the plain name.
function brand(t, end, name = plainName) {
  const u = t - (end ? 37.5 : 0),
    p = m(u, 0.24, 0.81),
    rise = S(p * pi)
  const x = 192 - 99 * p,
    y = (end ? 95 : 101) - 24 * rise - 2 * S(7 * u) + 3 * S(14 * u) * (1 - p)
  const sc = e(u, 0.17, 0.4)
  const bend =
    1 - 0.18 * Math.exp(-(((u - 0.8) / 0.075) ** 2)) + 0.1 * Math.exp(-(((u - 0.96) / 0.071) ** 2))
  if (u < 0.29) {
    const a = m(u, 0, 0.28)
    const xx = mix(end ? 60 : 192, x, a),
      yy = mix(end ? 151 : 18, y, a) - 20 * S(a * pi)
    box(xx - 6, yy - 6, 12, 12, orange)
  }
  if (u > 0.17) {
    c.save()
    c.translate(x, y)
    c.scale((3.03 * sc) / bend, 3.03 * sc * bend)
    c.rotate(-0.09 * rise + 0.027 * S(9 * u))
    c.drawImage(
      bitmap(40, 40, () => group(20, 20, () => bao(u, end))),
      -20,
      -20,
    )
    c.restore()
  }
  if (u > 0.65) burst(x + 2, y - 26, (u - 0.65) * 1.9, orange, 6, 25)
  if (!end && u > 1.05 && name === plainName) {
    let a = m(u, 1.05, 1.52)
    box(113 + 278 * a, 78 + 24 * a - 30 * S(pi * a), 5, 5, orange)
  }
  if (end && u > 1.12) {
    for (let j = 0; j < 3; j++)
      shine(
        58 + j * 38,
        70 - (j % 2) * 31,
        (2.8 + 2 * S(u * 9 + j)) * m(u, 1.12, 1.3) * (1 - m(u, 1.85, 2.3)),
        j === 1 ? gold : orange,
      )
  }
  name(u, end)
}
function plainName(u, end) {
  const name = 'Ngertiin'
  c.save()
  c.font = '820 43px DM,Arial'
  c.textBaseline = 'alphabetic'
  c.textAlign = 'left'
  c.fillStyle = '#172436'
  for (let j = 0; j < name.length; j++) {
    const a = 0.5 + 0.041 * j,
      k = e(u, a, a + 0.23)
    let ox = 135 + c.measureText(name.slice(0, j + 1)).width - c.measureText(name[j]).width
    c.globalAlpha = k
    c.fillText(name[j], ox, (end ? 110 : 117) + 12 * (1 - k) - 1.9 * S(k * pi))
  }
  c.restore()
  if (end)
    fade(m(u, 0.93, 1.28), () =>
      letters(
        'Your AI team. One step ahead.',
        192,
        157 + 9 * (1 - e(u, 0.95, 1.33)),
        14,
        '#354758',
        640,
      ),
    )
}
