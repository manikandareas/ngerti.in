const finish = root.classList.contains('teaser') ? 5.93 : 17.69
tl.from('.outro', { opacity: 0, duration: 0.18 }, finish)
pop('.outro .brand', finish, 0.74)
lift('.outro .line>div', finish + 0.085)
tl.from(
  '.daylight',
  { scale: 0.32, rotation: -68, opacity: 0, duration: 0.63, ease: 'back.out(1.8)' },
  finish + 0.29,
)
tl.to('.daylight', { rotation: 15, y: -9, duration: 0.93, ease: 'sine.inOut' }, finish + 0.93)
appear('.outro .url', finish + 0.41, 39, 0.4)
tl.from('.outro .url svg', { opacity: 0, x: -12, y: 12, duration: 0.3 }, finish + 0.65)
