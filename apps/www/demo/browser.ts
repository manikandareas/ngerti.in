import type { BrowserOutput } from '../../web/src/api/project-browser'
import type { Scene } from '../src/tour'

// The real LiveBrowser draws JPEG frames and pointer events. This build-only
// transport supplies those events locally, without a device or browser session.
export type Check = 'stuck' | 'yours' | 'solved' | 'back'
let scene: Scene | Check = 'open'
let refresh: (() => void) | undefined

export function showBrowser(next: Scene | Check) {
  if (scene === next) return
  scene = next
  refresh?.()
}

export function openSocket() {
  let idle: ReturnType<typeof setTimeout>
  const socket = {
    onmessage: null as null | ((event: MessageEvent) => void),
    capture() {
      clearTimeout(idle)
      idle = setTimeout(() => emit({ type: 'retry' }), 1100)
    },
    close() {
      clearTimeout(idle)
      refresh = undefined
      socket.onmessage = null
    },
  }
  const emit = (event: BrowserOutput) =>
    socket.onmessage?.(new MessageEvent('message', { data: JSON.stringify(event) }))
  refresh = () => {
    clearTimeout(idle)
    if (scene === 'stuck' || scene === 'yours' || scene === 'solved' || scene === 'back') {
      emit({
        type: 'frame',
        agent: scene === 'stuck' || scene === 'back',
        sensitive: false,
        width: 1440,
        height: 900,
        url: 'https://billing.example/invoices',
        back: true,
        forward: false,
        history: [],
        image: invoices(scene),
      })
      if (scene === 'stuck') emit({ type: 'pointer', x: 900, y: 640 })
      if (scene === 'back') emit({ type: 'pointer', x: 1230, y: 372, click: true })
      return
    }
    const filtered = scene === 'filter' || scene === 'export'
    emit({
      type: 'frame',
      recording: true,
      agent: true,
      sensitive: false,
      width: 1440,
      height: 900,
      url: 'https://studio.example/launch/waitlist',
      back: true,
      forward: false,
      history: [],
      image: waitlist(filtered, scene === 'export'),
    })
    const [x, y] = scene === 'open' ? [740, 345] : scene === 'filter' ? [81, 427] : [1340, 200]
    emit({ type: 'pointer', x, y, click: scene !== 'open' })
  }
  queueMicrotask(() => {
    emit({ type: 'ready', restored: false })
    refresh?.()
  })
  return socket
}

// Keep the stream alive during a pause without encoding unchanged frames.
export function send(socket: ReturnType<typeof openSocket>) {
  socket.capture()
}

function drawing() {
  const canvas = document.createElement('canvas')
  canvas.width = 1440
  canvas.height = 900
  const ctx = canvas.getContext('2d')!
  function box(x: number, y: number, w: number, h: number, fill: string, r = 0) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
  }
  function text(value: string, x: number, y: number, size = 34, color = '#252439', weight = 500) {
    ctx.font = weight + ' ' + size + 'px system-ui'
    ctx.fillStyle = color
    ctx.fillText(value, x, y)
  }
  return { box, text, image: () => canvas.toDataURL('image/jpeg', 0.9).split(',')[1] }
}

function invoices(step: Check) {
  const { box, text, image } = drawing()
  box(0, 0, 1440, 900, '#f4f7f6')
  box(0, 0, 1440, 104, '#1d3a33')
  text('Billing', 60, 67, 38, 'white', 700)
  if (step !== 'back') {
    box(320, 250, 800, 430, '#d5dfdb', 30)
    box(323, 253, 794, 424, 'white', 28)
    text('Are you human?', 385, 350, 58, '#1c2c28', 720)
    text('Tick the box to see your invoices.', 385, 415, 35, '#5b6b66')
    box(385, 485, 670, 125, '#eef3f1', 20)
    box(418, 516, 64, 64, step === 'solved' ? '#1f8a66' : '#8fa39c', 14)
    if (step === 'solved') text('✓', 431, 566, 50, 'white', 750)
    else box(423, 521, 54, 54, 'white', 10)
    text('I’m human', 515, 562, 40, '#1c2c28', 600)
    return image()
  }
  text('Invoices', 60, 220, 62, '#1c2c28', 750)
  box(60, 280, 1320, 540, 'white', 24)
  ;['December', 'November', 'October'].forEach((month, i) => {
    const y = 372 + i * 170
    if (i) box(100, y - 85, 1240, 2, '#e8eeec')
    text(month, 110, y + 13, 40, '#1c2c28', 620)
    text('Paid', 640, y + 12, 36, '#5b6b66')
    box(1090, y - 42, 240, 84, i ? '#e6f3ee' : '#1f8a66', 18)
    text(i ? 'Download' : '✓  Saved', i ? 1130 : 1138, y + 12, 34, i ? '#1f7a5b' : 'white', 650)
  })
  return image()
}

function waitlist(filtered: boolean, saved: boolean) {
  const { box, text, image } = drawing()
  box(0, 0, 1440, 900, '#f6f6fb')
  box(0, 0, 1440, 104, '#262338')
  // Leave the left side of the title bar clear for the native REC badge.
  box(450, 26, 50, 50, '#c6b7fe', 14)
  box(463, 40, 24, 22, '#50428c', 5)
  text('Studio North', 521, 65, 36, 'white', 700)
  text('/   Launch', 784, 65, 35, '#cdc7e1')
  text('Waitlist', 60, 211, 62, '#242239', 750)
  box(1025, 140, 350, 88, saved ? '#166a50' : '#6247d7', 18)
  text(saved ? '✓  CSV exported' : '↓  Export CSV', 1080, 196, 34, 'white', 650)
  const stats = [
    ['Signups', '1,258'],
    ['Duplicates', '18'],
    ['Unique contacts', '1,240'],
  ]
  stats.forEach(([name, count], i) => {
    const x = 60 + i * 447
    box(x, 265, 420, 120, i === 2 ? '#e5defe' : '#ffffff', 20)
    text(name, x + 26, 307, 28, '#5f5b73')
    text(count, x + 26, 361, 49, i === 2 ? '#5138bf' : '#242239', 700)
  })
  box(62, 408, 38, 38, filtered ? '#6247d7' : '#bbb8ca', 9)
  if (filtered) text('✓', 68, 438, 29, '#fff', 740)
  else box(66, 412, 30, 30, '#fff', 6)
  text('Unique only', 116, 439, 32)
  text(filtered ? '1,240 rows' : '1,258 rows', 1186, 439, 30, '#615c74')
  box(60, 480, 1315, 410, 'white', 20)
  const rows = [
    ['Ada Rivera', 'Organic', 'Verified'],
    ['Noah Lim', 'Referral', 'Verified'],
    ['Ada Rivera', 'Invite', 'Duplicate'],
    ['Zoe Park', 'Invite', 'Verified'],
    ['Eli Cruz', 'Organic', 'Verified'],
  ]
  ;['Name', 'Source', 'Status'].forEach((value, i) =>
    text(value, [100, 660, 1060][i], 534, 29, '#736e85'),
  )
  rows
    .filter((row) => !filtered || row[2] !== 'Duplicate')
    .slice(0, 4)
    .forEach(([name, source, status], i) => {
      const y = 607 + i * 80
      box(95, y - 48, 1245, 2, '#edecf2')
      text(name, 100, y + 4)
      text(source, 660, y + 4, 31, '#625e75')
      const ok = status === 'Verified'
      box(1055, y - 36, 195, 56, ok ? '#ddf5eb' : '#ffebda', 24)
      text(status, 1082, y + 1, 29, ok ? '#176949' : '#aa4a0a', 600)
    })
  return image()
}
