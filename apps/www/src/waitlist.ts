import { randomPixelAvatar, renderPixels, samplePose } from '../../../packages/pixel-avatar/engine'
import { eggPixels, spritePaths } from './sprites'
import { visitorId } from './visitor'

import type { PixelAvatar } from '../../../packages/pixel-avatar/engine'

// The meadow keeps an egg next to the team. A complete address hatches it into
// the bot that address seeds, and joining the waitlist sends the bot to the team.
const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!
const section = $<HTMLElement>('#start')
const stack = $<HTMLElement>('#start .stack')
const form = $<HTMLFormElement>('#waitlist')
const email = $<HTMLInputElement>('#waitlist-email')
const useCase = $<HTMLInputElement>('#waitlist-use')
const note = $<HTMLElement>('#waitlist-note')
const pass = $<HTMLElement>('.pass')
const newcomer = $<SVGGElement>('.newcomer')
const body = $<SVGGElement>('.newcomer .body')
const portrait = $<SVGGElement>('.pass svg g')
const petals = $<SVGGElement>('.petals')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

const FRAME_MS = 80
const BOOP_MS = 520
const TEAM_X = 204 // the free place left of Pip, in the meadow's own units
const HOME = note.textContent!

let bot: PixelAvatar | undefined
let cracked = false
let wobble = 0
let boopAt = -Infinity
let visible = false
let last = 0
let lastSprite = ''

function draw(now: number) {
  const calm = reduced.matches
  const boop = calm ? -1 : (now - boopAt) / BOOP_MS
  // Between keystrokes the egg still stirs every few seconds.
  const stir = calm ? 0 : Math.max(wobble, now % 3600 < 500 ? 1.3 : 0)
  const pixels = bot
    ? renderPixels(bot, samplePose(calm ? 'still' : bot.animation, now, 0, boop < 1 ? boop : -1))
    : eggPixels(Math.round(Math.sin(now / 65) * stir), cracked)
  wobble *= 0.86
  const sprite = spritePaths(pixels)
  if (sprite === lastSprite) return
  lastSprite = sprite
  body.innerHTML = sprite
  if (bot) portrait.innerHTML = sprite
}

function loop(now: number) {
  if (!visible || reduced.matches) return
  if (now - last >= FRAME_MS) {
    last = now
    draw(now)
  }
  requestAnimationFrame(loop)
}

new IntersectionObserver(([entry]) => {
  if (visible === entry.isIntersecting) return
  visible = entry.isIntersecting
  if (visible) requestAnimationFrame(loop)
}).observe(section)
reduced.addEventListener('change', () => {
  draw(performance.now())
  if (visible) requestAnimationFrame(loop)
})

/** Throws square bits from a point in the meadow. */
function burst(x: number, y: number, colors: string[], count: number, reach: number) {
  if (reduced.matches) return
  for (let i = 0; i < count; i++) {
    const bit = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    const size = 1.5 + (i % 3)
    bit.setAttribute('width', String(size))
    bit.setAttribute('height', String(size))
    bit.setAttribute('fill', colors[i % colors.length])
    petals.append(bit)
    const angle = Math.PI * (0.12 + 0.76 * Math.random())
    const speed = reach * (0.45 + 0.55 * Math.random())
    const dx = Math.cos(angle) * speed
    const up = Math.sin(angle) * speed
    const frames = Array.from({ length: 13 }, (_, frame) => {
      const t = frame / 12
      return {
        transform: `translate(${x + dx * t}px, ${y - up * (3.2 * t - 2.8 * t * t)}px)`,
        opacity: t < 0.7 ? 1 : (1 - t) / 0.3,
      }
    })
    bit.animate(frames, { duration: 700 + 500 * Math.random() }).onfinish = () => bit.remove()
  }
}

const spot = () => {
  const { e, f } = new DOMMatrix(getComputedStyle(newcomer).transform)
  return { x: e, y: f }
}

const address = () => email.value.trim().toLowerCase()
const complete = () => email.validity.valid && /@[^@\s]+\.[^@\s.]{2,}$/.test(address())

let hatching: ReturnType<typeof setTimeout> | undefined
function settle() {
  clearTimeout(hatching)
  if (bot?.seed === address()) return
  cracked = complete()
  // Wait for a pause in typing: a@b.co is on the way to a@b.com.
  if (cracked) hatching = setTimeout(hatch, 420)
  else bot = undefined
  if (reduced.matches) draw(0)
}

function hatch() {
  clearTimeout(hatching)
  const next = randomPixelAvatar(address())
  // A bot that sleeps through its own arrival would look broken.
  if (next.animation === 'sleep' || next.animation === 'still') next.animation = 'idle'
  bot = next
  boopAt = performance.now()
  draw(boopAt)
  const { x, y } = spot()
  burst(x, y - 14, ['#fff1d6', '#fffdf5', '#e6c9a0'], 12, 26)
}

email.addEventListener('input', () => {
  email.removeAttribute('aria-invalid')
  wobble = Math.min(3, wobble + 1.2)
  form.toggleAttribute('data-ready', complete())
  if (form.hasAttribute('data-error')) say()
  settle()
})

function say(error?: string) {
  note.textContent = error ?? HOME
  form.toggleAttribute('data-error', Boolean(error))
}

function refuse(message: string, field = false) {
  say(message)
  if (field) {
    email.setAttribute('aria-invalid', 'true')
    email.focus()
  }
  if (!reduced.matches)
    form.querySelector('.field')!.animate(
      [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 300, easing: 'ease-out' },
    )
}

async function joinTeam() {
  const { x, y } = spot()
  const land = () => {
    newcomer.style.transform = `translate(${TEAM_X}px, ${y}px)`
  }
  if (reduced.matches) return land()
  const hops = Math.max(1, Math.round((TEAM_X - x) / 25))
  for (let hop = 0; hop < hops; hop++) {
    const from = x + ((TEAM_X - x) * hop) / hops
    const step = (TEAM_X - x) / hops
    const arc = Array.from({ length: 13 }, (_, frame) => {
      const t = frame / 12
      return { transform: `translate(${from + step * t}px, ${y - 4 * 17 * t * (1 - t)}px)` }
    })
    await newcomer.animate(arc, { duration: 300, fill: 'forwards' }).finished
    burst(from + step, y, ['#b0d87d', '#e59962'], 4, 9)
  }
  land()
  newcomer.getAnimations().forEach((animation) => animation.cancel())
  boopAt = performance.now()
  burst(261, 66, ['#ffd465', '#ff7259', '#af77e4', '#57d69f', '#fff7e9'], 54, 92)
  document.querySelectorAll('#start .cheer').forEach((mate, i) =>
    mate.animate(
      [0, -15, 0, -7, 0].map((up) => ({ transform: `translateY(${up}px)` })),
      { duration: 620, delay: i * 70, easing: 'ease-out' },
    ),
  )
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (form.getAttribute('aria-busy') === 'true') return
  if (!complete()) return refuse('Enter a valid email address.', true)
  email.removeAttribute('aria-invalid')
  say()
  form.setAttribute('aria-busy', 'true')
  email.readOnly = useCase.readOnly = true
  const task = useCase.value.trim()
  let status = 0
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: address(), ...(task ? { useCase: task } : {}), visitorId }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok || (await response.json()).ok === true) status = response.status
  } catch {
    // Offline or timed out: handled below like any other failed save.
  }
  email.readOnly = useCase.readOnly = false
  form.removeAttribute('aria-busy')
  if (status === 400) return refuse('Enter a valid email address.', true)
  if (status === 429) return refuse('Too many tries. Please try again in an hour.')
  if (status !== 200) return refuse("We couldn't save that. Please try again.")

  if (bot?.seed !== address()) hatch()
  $('.pass .address').textContent = address()
  $('.pass .name').textContent = bot!.name
  form.inert = true
  pass.inert = false
  stack.setAttribute('data-joined', '')
  $<HTMLElement>('.pass h3').focus({ preventScroll: true })
  void joinTeam()
})

// Every "Join waitlist" link lands on the form, ready to type. On a phone that
// would throw the keyboard over the page mid-scroll, so there it only scrolls.
document.addEventListener('click', (event) => {
  if (!(event.target as Element).closest?.('a[href="#start"]')) return
  if (matchMedia('(pointer: fine)').matches && !form.inert) {
    // After the browser has moved focus to the link's target.
    setTimeout(() => email.focus({ preventScroll: true }))
  }
})
