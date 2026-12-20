// Handoff from the message to the team.
appear('.team', 4.66, 88, 0.48)
lift('.team .line>div', 4.79)
const order = ['.Milo', '.Pip', '.Nori']
order.forEach((p, i) => {
  const at = 4.72 + i * 0.23
  tl.from(
    p + ' .avatar',
    {
      scale: 0.23,
      opacity: 0,
      y: 88,
      rotation: (1 - i) * -12,
      transformOrigin: '50% 85%',
      duration: 0.52,
      ease: 'back.out(1.8)',
    },
    at,
  )
  tl.from(p + ' .ground', { scale: 0, opacity: 0, duration: 0.35 }, at)
  tl.from(
    p + ' b, ' + p + ' span',
    { opacity: 0, y: 24, duration: 0.32, stagger: 0.055 },
    at + 0.17,
  )
  drift(p + ' .avatar', at + 0.54, 2)
  tl.to(
    p + ' .ground',
    { scaleX: 0.84, duration: 0.44, yoyo: true, repeat: 2, ease: 'sine.inOut' },
    at + 0.54,
  )
})
appear('.tracks', 4.91, 12)
all('.tracks circle').forEach((dot, i) => {
  tl.to(dot, { x: i ? 208 : -208, duration: 0.47, ease: 'sine.inOut' }, 5.1)
  tl.to(dot, { y: -56, duration: 0.235, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 5.1)
  tl.to(dot, { opacity: 0, duration: 0.16 }, 5.46)
})
tl.to('.team', { opacity: 0, y: -145, scale: 0.93, duration: 0.43, ease: 'power3.in' }, 6.43)

// Pull back the white canvas to reveal the same room at daybreak.
tl.set('.clock', { xPercent: tall ? 0 : 206, scale: tall ? 1.15 : 0.94 }, 5.28)
tl.set('.desk', { width: tall ? '115%' : '71%', xPercent: tall ? 3 : 5 }, 5.28)
tl.set('.world', { scale: 1.06 }, 5.28)
tl.fromTo(
  '.veil',
  { clipPath: 'inset(0% 0% 0% 0% round 0px)' },
  {
    immediateRender: false,
    clipPath: 'inset(0% 0% 100% 0% round 0px)',
    duration: 0.66,
    ease: 'power3.inOut',
  },
  6.58,
)
tl.fromTo(
  '.window',
  { clipPath: 'inset(47% 28% 5% 28% round 86px)' },
  {
    clipPath: 'inset(0% 0% 0% 0% round 0px)',
    duration: 0.68,
    ease: 'power3.inOut',
    immediateRender: false,
  },
  6.58,
)
tl.to('.world', { scale: 1, duration: 2.5, ease: 'sine.inOut' }, 7)
tl.to('.stars', { y: -38, opacity: 0, duration: 0.98, ease: 'sine.inOut' }, 7.15)
tl.to('.panorama g[fill="var(--cloud)"]', { x: 46, duration: 3.2, ease: 'sine.inOut' }, 6.79)
tl.to('.nightfall,.lights', { opacity: 0, duration: 1.16, ease: 'sine.inOut' }, 7.21)
tl.to('.sunrise', { opacity: 0, duration: 1.08, ease: 'sine.inOut' }, 8.28)
tl.to(
  '.world',
  {
    '--far': '#cb869b',
    '--building': '#946e92',
    '--near': '#68577f',
    '--glass-lit': '#fbc897',
    '--cloud': '#ffddd8',
    duration: 0.89,
    ease: 'sine.inOut',
  },
  7.29,
)
tl.to(
  '.world',
  {
    '--far': '#d9adb6',
    '--building': '#a2a1bb',
    '--near': '#76799c',
    '--glass-lit': '#ffe2c0',
    '--cloud': '#fff7ee',
    duration: 1.05,
    ease: 'sine.inOut',
  },
  8.2,
)
tl.to('.sunrise-sun', { opacity: 1, y: 42, x: 171, duration: 1.73, ease: 'power2.out' }, 7.65)
tl.to('.clock', { scale: tall ? 1.36 : 1.15, duration: 0.65, ease: 'back.out(1.75)' }, 7.1)
tl.to(
  '.clock',
  { scale: tall ? 1.17 : 0.98, rotation: -4, duration: 0.115, yoyo: true, repeat: 1 },
  8.25,
)
tl.set(readings[0], { opacity: 0 }, 8.35).set(readings[1], { opacity: 1 }, 8.35)
tl.fromTo('.morning-title', { opacity: 0, y: 34 }, { opacity: 1, y: 0, duration: 0.41 }, 7.04)
tl.to('.morning-title', { opacity: 0, y: -22, duration: 0.32 }, 9.26)
tl.fromTo('.iris', { scale: 0 }, { scale: 18, duration: 0.66, ease: 'power3.inOut' }, 9.27)
tl.fromTo(
  '.work',
  { backgroundColor: 'rgba(255,255,255,0)' },
  { backgroundColor: '#ffffff', duration: 0.26 },
  9.64,
)
tl.set('.window', { visibility: 'hidden' }, 10.07)

// The list, the draft and user approval share a stage.
tl.set('.work', { visibility: 'hidden' }, 0)
tl.set('.work', { visibility: 'visible' }, 9.54)
const stage = (name, start, stop) => {
  const step = '.' + name
  if (name === 'data') {
    tl.from(step, { opacity: 0, y: 60, duration: 0.28 }, start)
  } else {
    tl.from(step, { yPercent: 100, duration: 0.62, ease: 'power3.inOut' }, start)
  }
  pop(step + ' .float', start, 0.32)
  drift(step + ' .float', start + 0.48, 3)
  lift(step + ' .line>div', start + 0.05)
  tl.from(
    step + ' .panel',
    { scale: 0.76, rotation: 3, y: 90, opacity: 0, duration: 0.55, ease: 'power4.out' },
    start + 0.08,
  )
  tl.to(
    step + ' .panel',
    { scale: 1.036, rotation: -0.45, duration: stop - start - 0.65, ease: 'sine.inOut' },
    start + 0.64,
  )
  if (name === 'decision') {
    tl.to(step, { y: -163, scale: 0.94, opacity: 0, duration: 0.34, ease: 'power3.in' }, stop)
  } else {
    tl.to(step, { yPercent: -100, duration: 0.62, ease: 'power3.inOut' }, stop)
  }
}
stage('data', 9.54, 12.52)
appear('.additions', 10.34, 44, 0.35)
appear('.removals', 11.23, 44, 0.35)
const reels = all('.reel span')
for (const [i, n] of [3, 12].entries()) {
  tl.to(reels[i], { yPercent: (-100 * n) / (n + 2), duration: 0.76, ease: 'power2.inOut' }, 10.49)
  tl.to(
    reels[i],
    { yPercent: (-100 * (n + 1)) / (n + 2), duration: 0.36, ease: 'power3.inOut' },
    11.5,
  )
}
stage('writing', 12.52, 14.94)
appear('.mail .to', 13.02, 25, 0.32)
appear('.mail .subject', 13.16, 28, 0.34)
tl.from('.letter span', { opacity: 0, duration: 0.065, stagger: 0.011 }, 13.43)
appear('.signature', 14.17, 17, 0.23)
stage('decision', 14.94, 17.47)
tl.from(
  '.review .cursor',
  { x: 328, y: 248, scale: 1.3, opacity: 0, duration: 0.74, ease: 'power3.inOut' },
  15.9,
)
tl.from('.focus', { opacity: 0, scale: 1.12, duration: 0.28 }, 16.41)
tl.to('.review .cursor', { scale: 0.95, y: 3, duration: 0.18 }, 16.66)
