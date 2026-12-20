// A dedicated eight-second portrait edit. Keep the decision and both brand beats.
tl.to('.stars,.nightfall,.lights', { opacity: 0, duration: 0.69, ease: 'sine.inOut' }, 2.09)
tl.to('.sunrise', { opacity: 0, duration: 0.76, ease: 'sine.inOut' }, 2.68)
tl.to('.sunrise-sun', { opacity: 1, y: 42, x: 171, duration: 1.18, ease: 'power2.out' }, 2.2)
tl.to(
  '.world',
  {
    '--far': '#d9adb6',
    '--building': '#a2a1bb',
    '--near': '#76799c',
    '--glass-lit': '#ffe2c0',
    '--cloud': '#fff7ee',
    duration: 1.24,
    ease: 'sine.inOut',
  },
  2.07,
)
tl.set(readings[0], { opacity: 0 }, 2.72).set(readings[1], { opacity: 1 }, 2.72)
tl.to('.clock', { scale: 1.25, duration: 0.37, ease: 'back.out(1.8)' }, 2.63)
tl.to('.window', { yPercent: -100, duration: 0.61, ease: 'power3.inOut' }, 3.36)
tl.from('.decision', { yPercent: 100, duration: 0.61, ease: 'power3.inOut' }, 3.36)
pop('.agent .float', 3.58)
lift('.agent .line>div', 3.59)
drift('.agent .float', 4.1, 3)
tl.from(
  '.review .cursor',
  { x: 358, y: 221, opacity: 0, duration: 0.72, ease: 'power3.inOut' },
  4.13,
)
tl.from('.focus', { opacity: 0, scale: 1.15, duration: 0.28 }, 4.74)
tl.to('.decision', { scale: 0.93, opacity: 0, y: -121, duration: 0.33, ease: 'power3.in' }, 5.7)
