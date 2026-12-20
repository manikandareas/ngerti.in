tl.to('.veil', { opacity: 0.88, duration: 0.41, ease: 'sine.inOut' }, 1.85)
tl.from('.composer', { opacity: 0, y: 330, scale: 0.86, duration: 0.55, ease: 'power4.out' }, 1.93)
tl.to('.composer', { scale: 1.045, duration: 1.96, ease: 'sine.inOut' }, 2.48)
pop('.recipient .avatar', 2.07)
tl.from('.controls b', { backgroundColor: '#c4c2c4', duration: 0.2 }, 2.35)
const chars = all('.prompt span')
const charTimes = chars.map(
  (node, i) => 2.31 + i * 0.024 + (node.parentNode.previousElementSibling ? 0.12 : 0),
)
chars.forEach((node, i) => {
  tl.set(node, { opacity: 0 }, 0).set(node, { opacity: 1 }, charTimes[i])
  tl.set(
    '.prompt i',
    { x: node.offsetLeft + node.offsetWidth + 3, y: node.offsetTop + 3 },
    charTimes[i],
  )
})
tl.to('.prompt i', { opacity: 0, duration: 0.1 }, 3.86)
tl.from(
  '.composer .cursor',
  { opacity: 0, x: 280, y: 300, duration: 0.64, ease: 'power3.inOut' },
  3.57,
)
tl.to(
  '.controls b, .composer .cursor',
  { scale: 0.84, duration: 0.105, repeat: 1, yoyo: true, ease: 'sine.inOut' },
  4.2,
)
tl.to('.controls b svg', { y: -38, opacity: 0, duration: 0.18, ease: 'power3.in' }, 4.31)
tl.to('.composer', { opacity: 0, scale: 0.72, y: -172, duration: 0.4, ease: 'power3.in' }, 4.45)
tl.to('.veil', { opacity: 1, duration: 0.38 }, 4.44)
