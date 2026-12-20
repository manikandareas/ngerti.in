const root = document.querySelector('#film')
const tall = root.classList.contains('tall')
const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } })
const q = (s) => document.querySelector(s)
const all = (s) => Array.from(document.querySelectorAll(s))
const appear = (s, time, y = 80, duration = 0.55) => tl.from(s, { opacity: 0, y, duration }, time)
const pop = (s, time, scale = 0.52) =>
  tl.from(s, { opacity: 0, scale, duration: 0.48, ease: 'back.out(1.65)' }, time)
const lift = (s, time) =>
  tl.from(s, { yPercent: 115, stagger: 0.095, duration: 0.58, ease: 'power4.out' }, time)
const drift = (s, time, count) =>
  tl.to(s, { y: -14, duration: 0.44, yoyo: true, repeat: count, ease: 'sine.inOut' }, time)
const short = root.classList.contains('proof') || root.classList.contains('teaser')
const readings = all('[data-clock-reading]')
gsap.set(readings.slice(1), { opacity: 0 })
gsap.set('.sunrise-sun', { x: 169, y: 125, opacity: 0 })
tl.from('.window', { scale: 0.94, borderRadius: 112, duration: 0.83, ease: 'power4.out' }, 0)
tl.from('.world', { scale: 1.13, duration: 2.02, ease: 'power2.out' }, 0)
tl.from('.intro .brand', { y: 14, duration: 0.39 }, 0)
tl.from(
  '.intro h1',
  { y: 38, scale: 0.94, transformOrigin: '0 50%', duration: 0.76, ease: 'power4.out' },
  0,
)
pop('.intro h1 svg', 0.29)
tl.from('.intro h1 svg', { rotation: -29, duration: 0.63 }, 0.29)
drift('.intro h1 svg', 0.79, 2)
pop('.clock', 0.16)
tl.to(
  '.stars use',
  {
    opacity: 0.1,
    stagger: 0.095,
    duration: 0.5,
    repeat: short ? 7 : 15,
    yoyo: true,
    ease: 'sine.inOut',
  },
  0,
)
tl.to(
  '.worker',
  {
    y: -2.2,
    rotation: 1.6,
    transformOrigin: '50% 100%',
    duration: 0.22,
    repeat: short ? 20 : 43,
    yoyo: true,
    ease: 'sine.inOut',
  },
  0,
)
tl.to(
  '.caret',
  { opacity: 0, duration: 0.44, ease: 'steps(1)', repeat: short ? 9 : 20, yoyo: true },
  0,
)
tl.to(
  '.intro',
  { opacity: 0, x: tall ? 0 : -180, y: tall ? -150 : 0, duration: 0.39, ease: 'power3.in' },
  1.58,
)
const box = q('.window')
tl.to(
  '.window',
  {
    x: -box.offsetLeft,
    y: -box.offsetTop,
    width: '100%',
    height: '100%',
    borderRadius: 0,
    duration: 0.71,
    ease: 'power3.inOut',
  },
  1.52,
)
// Keep the celestial artwork round as the window opens to full bleed.
const feed = root.classList.contains('feed')
const [xPercent, width] = !tall ? [11.72, '145%'] : feed ? [-11.06, '333%'] : [-15.03, '473%']
tl.to('.panorama', { xPercent, width, duration: 0.71, ease: 'power3.inOut' }, 1.52)
if (!tall)
  tl.to('.desk', { xPercent: 6.33, width: '79%', duration: 0.71, ease: 'power3.inOut' }, 1.52)

tl.to('.meteor', { opacity: 1, duration: 0.1 }, 0.76)
tl.to('.meteor', { x: -158, y: 98, duration: 0.46, ease: 'sine.in' }, 0.76)
tl.to('.meteor', { opacity: 0, duration: 0.18 }, 1.04)
