// Driven by absolute seconds so both bookends can also be used in shorter edits.
function animateBao(end, s, r, m, e, pop) {
  const u = end ? 0.08 : 0.01,
    jump = m(0.24 + u, 0.84 + u),
    arc = Math.sin(Math.PI * jump)
  const reveal = e(0.55 + u, 1.04 + u)
  const catchTime = m(0.01, 0.32)
  const travel = m(0.92, 1.48)
  scale(
    'pixel',
    473,
    268,
    end ? 0.5 + 0.5 * catchTime : 1 - 0.14 * Math.sin(Math.PI * catchTime),
    1 - r(0.29, 0.43),
    90 * (1 - catchTime),
    end ? -469 * (1 - e(0, 0.32)) : 0,
    end ? -28 * Math.sin(Math.PI * catchTime) : -193 * (1 - catchTime),
  )
  scale(
    'shadow',
    263,
    end ? 334 : 350,
    1 - arc * 0.44,
    r(0.36, 0.56) * (1 - r(0.9, 1.13)),
    0,
    210 * (1 - jump),
  )
  scale(
    'bao',
    263,
    269,
    0.28 + 0.72 * e(0.24 + u, 0.48 + u) + 0.038 * Math.sin(Math.PI * r(0.81 + u, 1.03 + u)),
    r(0.23 + u, 0.38 + u),
    -8 * Math.sin(jump * Math.PI * 2),
    210 * (1 - jump),
    -81 * arc,
  )
  move('word', 27 * (1 - reveal), 2 * (1 - reveal), reveal)
  pop('spark', 0.65 + u, 0.89 + u, 307, 180)
  move('tag', 0, (1 - reveal) * 21, r(0.84, 1.19))
  if (end) move('spark', 0, -15 * r(0.75, 1.2), r(0.69, 0.85) * (1 - r(0.97, 1.19)))
  move(
    'exit',
    -515 * (1 - travel) + 158 * travel,
    -49 * (1 - travel) - 56 * Math.sin(travel * Math.PI) + 184 * travel * travel,
    r(0.92, 1.02),
  )
  if (!end) scale('scene', 473, 268, 1 - 0.025 * m(1.22, 1.5), 1 - m(1.32, 1.5) * 0.55)
}
