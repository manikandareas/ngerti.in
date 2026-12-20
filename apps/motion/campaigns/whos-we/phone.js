function phone(t, fixed) {
  let press = fixed ? 1 : m(t, 3.46, 4.35),
    b = m(t, 30.95, 31.58),
    entry = fixed ? 1 : e(t, 1.42, 1.97)
  let bump = 0
  for (let tap of [4.49, 5.05])
    if (t > tap) bump += S((t - tap) * 76) * Math.exp(-14 * (t - tap)) * 3.2
  let s = mix(0.284, 0.532, press) + 0.017 * m(t, 2.16, 3.42)
  s = mix(s, 0.324, b)
  const x = mix(192 + bump, 31 + 178 * 0.324, b)
  const y = mix(94 - 302 * s + 65 * (1 - entry), 98 - 378 * s, press)
  const dy = mix(y, 9, b)
  const success = t >= 30.46
  const reveal = fixed ? 1 : entry
  box(0, 0, W, H, 'white')
  tileWipe(
    fixed ? 1 : m(t, 1.4, 2),
    () => {
      garden(5 + t * 0.83)
      drifting(20)
    },
    3,
    5,
  )
  tileWipe((fixed ? 0.5 : 0.59) + 0.012 * S(t * 2), () => box(0, 0, W, H, '#fff'), 0, 5)
  if (t < 3.9)
    fade(m(t, 1.67, 2.23) * (1 - m(t, 3.3, 3.99)), () => {
      waves(t, 24, 127, 32)
      waves(t + 0.4, 268, 127, 32)
    })
  if (t > 30.93) fade(b, () => box(0, 0, 384, 216, '#f0f7f5'))
  inputFace.style.display = success ? 'none' : 'block'
  joinedFace.style.display = success ? 'block' : 'none'
  let cover = fixed ? 0 : e(t, 3.85, 4.34)
  // Show the before state by letting the same notice overlap the last form control.
  notice.style.transform = 'translateY(' + -88 * cover + 'px)'
  notice.style.boxShadow = '0 -8px 20px rgba(24,51,49,' + 0.12 * cover + ')'
  const left = x - 178 * s
  if (t > 29 && t < 29.5) {
    const f = m(t, 29.12, 29.5)
    const gx = 719 - m(t, 26.55, 29.54) * 422
    putView(
      form,
      mix(gx, 192, f) - 178 * mix(0.183, s, f),
      mix(119 - 320 * 0.183, dy, f),
      mix(0.183, s, f),
      1,
    )
  } else putView(form, left, dy, s, reveal)
  const join = select('.join', inputFace)
  join.style.transform = 'scale(' + (1 - 0.052 * Math.exp(-(((t - 30.32) / 0.069) ** 2))) + ')'
  let ty = dy + 384 * s
  if (!fixed)
    front(() => {
      ring(x, ty, t - 4.49, '#f64427')
      ring(x, ty, t - 5.05, '#f64427')
    })
  else
    front(() => {
      ring(x, ty, t - 30.29, '#0c8b73')
      if (success) burst(x, dy + 267 * s, (t - 30.46) * 1.65, '#06ae7e', 8, 32)
    })
  if (b > 0) {
    putView(checks, 175 + 84 * (1 - b), 43, 0.498, b)
    for (const [j, item] of [...checks.querySelectorAll('.result')].entries()) {
      const hit = [30.48, 31.58, 32][j]
      item.classList.toggle('pending', t < hit)
      item.style.transform = 'translateX(' + 7 * (1 - e(t, hit - 0.09, hit + 0.07)) + 'px)'
    }
  }
}
function pathPhone(x, y) {
  if (x > 469) return
  const scale = 0.183
  putView(form, x - 178 * scale, y - 320 * scale, scale)
  inputFace.style.display = 'block'
  joinedFace.style.display = 'none'
  notice.style.transform = 'none'
  notice.style.boxShadow = 'none'
  select('.join', inputFace).style.transform = 'none'
}
function paint(t) {
  T = t
  beat = t * 2
  mounted.clear()
  for (const ctx of [c, frameTop]) {
    ctx.setTransform(5, 0, 0, 5, 0, 0)
    ctx.globalAlpha = 1
    ctx.imageSmoothingEnabled = false
  }
  frameTop.clearRect(0, 0, 384, 216)
  box(0, 0, 384, 216, '#fff')
  if (t < 1.5) brand(t, false)
  else if (t < 5.75) phone(t, false)
  else if (t < 11.5) founder(t)
  else if (t < 13.99) write(t)
  else if (t < 16) {
    if (t < 14.28) write(t)
    dispatch(t)
  } else if (t < 19) studio(t)
  else if (t < 21.5) browserScene(t)
  else if (t < 23.91) nori(t)
  else if (t < 26.5) showCode(t)
  else if (t < 29.5) pathWorld(t)
  else if (t < 32.5) phone(t, true)
  else if (t < 35.25) report(t)
  else if (t < 37.5) founder(t, true)
  else brand(t, true)
  if (t > 11.24 && t < 11.5) {
    tileWipe(m(t, 11.24, 11.5), () => box(0, 0, 384, 216, 'white'), 0, 4)
  }
  if (t > 15.61 && t < 16) tileWipe(m(t, 15.61, 16), () => studio(t), 1, 5)
  if (t > 18.64 && t < 19) {
    tileWipe(m(t, 18.64, 19), () => box(0, 0, 384, 216, 'white'), 0, 4)
    browserScene(t)
  }
  if (t >= 21.5 && t < 21.58) browserScene(t)
  if (t > 23.09 && t < 23.91) showCode(t)
  if (t >= 26.5 && t < 26.98) showCode(t)
  if (t > 29.15 && t < 29.5) tileWipe(m(t, 29.15, 29.5), () => phone(t, true), 1, 5)
  if (t > 34.78 && t < 35.25) tileWipe(m(t, 34.78, 35.25), () => founder(t, true), 3, 4)
  if (t > 37.21 && t < 37.5) {
    tileWipe(m(t, 37.21, 37.51), () => box(0, 0, W, H, '#fff'), 0, 6)
    front(() => tileWipe(m(t, 37.21, 37.51), () => box(0, 0, W, H, '#fff'), 0, 6))
  }
  for (const v of dataScreens)
    if (!mounted.has(v)) {
      v.style.visibility = 'hidden'
      v.style.opacity = 0
    }
  front(() => caption(t))
}
