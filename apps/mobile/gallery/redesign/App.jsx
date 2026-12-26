import { useEffect, useRef, useState } from 'react'
import { params, send, go } from '../rn'
import { selectPreview, boards, columns, goals, task } from '../fixtures'
import { Demo, Dock } from './ui'
import { Chat, ChatLayer, Chats, Decisions, Drawer, Document, Compose, Welcome } from './Chat'
import { Code, CodeLayer, CodeTask, Remote, Review, Terminal, Project } from './Code'
import { Work, WorkLayer } from './Work'
import { Account, AccountLayer, Bot, Connect, Kit, Picker } from './More'

const pages = {
  home: Chat,
  mochi: Chat,
  team: Chat,
  delegation: Chat,
  events: Chat,
  aria: Chat,
  result: Chat,
  picture: Chat,
  reply: Chat,
  attached: Chat,
  queue: Chat,
  setup: Chat,
  'read-only': Chat,
  chats: Chats,
  search: Chats,
  'chat-swipe': Chats,
  loading: Chats,
  error: Chats,
  welcome: Welcome,
  document: Document,
  decision: Decisions,
  multi: Decisions,
  plan: Decisions,
  danger: Decisions,
  permission: Decisions,
  signin: Decisions,
  cleared: Decisions,
  code: Code,
  'code-search': Code,
  'code-swipe': Code,
  task: CodeTask,
  review: Review,
  'code-files': Project,
  terminal: Terminal,
  remote: Remote,
  control: Remote,
  work: Work,
  board: Work,
  goals: Work,
  routines: Work,
  'routine-swipe': Work,
  offline: Chat,
  'new-bot': Bot,
  bot: Bot,
  share: Compose,
  kit: Kit,
}
for (const id of [
  'account',
  'computers',
  'market',
  'skills',
  'files',
  'logins',
  'memory',
  'usage',
  'members',
  'audit',
  'notifications',
  'security',
  'memory-swipe',
  'cancel-invite',
  'protected',
])
  pages[id] = Account
for (const id of [
  'scan',
  'address',
  'email',
  'password',
  'code-entry',
  'second',
  'confirm',
  'ready',
  'locked',
  'signed-out',
  'update',
])
  pages[id] = Connect

const layers = {
  drawer: ['home', Drawer],
  'new-chat': ['home', ChatLayer],
  'new-group': ['chats', ChatLayer],
  compose: ['home', Compose],
  voice: ['home', ChatLayer],
  microphone: ['home', ChatLayer],
  add: ['mochi', ChatLayer],
  'team-add': ['team', ChatLayer],
  mention: ['team', ChatLayer],
  hold: ['mochi', ChatLayer],
  failed: ['mochi', ChatLayer],
  viewer: ['picture', ChatLayer],
  access: ['mochi', ChatLayer],
  run: ['aria', ChatLayer],
  'bot-status': ['mochi', ChatLayer],
  'group-status': ['delegation', ChatLayer],
  'code-status': ['task', CodeLayer],
  runtime: ['new-bot', Picker],
  model: ['bot', Picker],
  servers: ['home', Picker],
  'code-filter': ['code', CodeLayer],
  'new-code': ['code', CodeLayer],
  'code-comment': ['review', CodeLayer],
  ship: ['review', CodeLayer],
  boards: ['board', WorkLayer],
  ticket: ['board', WorkLayer],
  move: ['board', WorkLayer],
  'goal-menu': ['goals', WorkLayer],
  'goal-stop': ['goals', WorkLayer],
  invite: ['members', AccountLayer],
  'member-remove': ['members', AccountLayer],
  'device-out': ['security', AccountLayer],
  'skill-remove': ['skills', AccountLayer],
  remove: ['account', AccountLayer],
  'sign-out': ['account', AccountLayer],
  more: ['bot', AccountLayer],
  rename: ['bot', AccountLayer],
  instructions: ['bot', AccountLayer],
  archive: ['bot', AccountLayer],
  'kit-sheet': ['kit', AccountLayer],
}
const roots = {
  home: [
    'home',
    'offline',
    'mochi',
    'team',
    'aria',
    'delegation',
    'events',
    'result',
    'reply',
    'attached',
    'picture',
    'failed',
    'read-only',
    'setup',
    'queue',
    'chats',
    'chat-swipe',
    'welcome',
  ],
  work: ['work', 'routines', 'routine-swipe', 'goals', 'board'],
  code: ['code', 'code-swipe', 'code-search'],
}
const initial = {
  messages: {},
  drafts: {},
  bot: 'Mochi',
  runtime: 'Codex',
  model: 'GPT',
  server: 'Studio Kecil',
  board: boards[0].name,
  ticket: columns[0].cards[0],
  goal: goals[0],
  task: task.title,
  assigned: 'mochi',
  computer: 'Semua komputer',
  project: 'Semua project',
  comments: [],
  hidden: [],
  moved: {},
}
function previewRoute(next, prev, internal) {
  selectPreview(next)
  const layer = layers[next.screen]
  let page = layer?.[0] ?? next.screen
  if (
    layer &&
    internal &&
    prev &&
    [
      'drawer',
      'new-chat',
      'compose',
      'voice',
      'microphone',
      'servers',
      'runtime',
      'model',
      'add',
      'hold',
      'access',
      'new-group',
      'run',
      'bot-status',
      'group-status',
      'code-filter',
    ].includes(next.screen)
  )
    page = prev.page
  if (['runtime', 'model'].includes(next.screen) && next.journey === 'develop') page = 'code'
  let trail = []
  if (layer && internal && prev) {
    const previous = prev.trail.indexOf(next.screen)
    trail = previous < 0 ? [...prev.trail, prev.id] : prev.trail.slice(0, previous)
  }
  return { ...next, page, id: next.screen, trail, Overlay: layer?.[1], Page: pages[page] }
}

export function Redesign() {
  const pending = useRef('')
  const [route, navigate] = useState(() =>
    params.has('screen') ? previewRoute(Object.fromEntries(params)) : null,
  )
  const [data, patch] = useState(initial)
  const [toast, say] = useState('')
  const timer = useRef()
  const scroll = useRef(null)
  const offsets = useRef({})
  const edit = (values) => patch((old) => ({ ...old, ...values }))
  function notify(message) {
    say(message)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => say(''), 2200)
  }
  function open(id, changes) {
    if (changes) edit(changes)
    // Keep a peek at progress inside the current guided step.
    if (route.journey && id.endsWith('-status')) {
      navigate({ ...route, id, Overlay: layers[id][1] })
      return
    }
    pending.current = id
    go(id)
  }
  useEffect(() => {
    const receive = (e) => {
      if (e.source !== parent || e.origin !== location.origin || !e.data?.preview) return
      const next = e.data.preview
      const internal = pending.current === next.screen
      pending.current = ''
      navigate((prev) =>
        prev?.id === next.screen && prev?.option === next.option
          ? prev
          : previewRoute(next, prev, internal),
      )
    }
    window.addEventListener('message', receive)
    if (!params.has('screen')) send({ mounted: true })
    return () => {
      window.removeEventListener('message', receive)
      clearTimeout(timer.current)
    }
  }, [])
  useEffect(() => {
    if (!route) return
    const el = scroll.current
    if (el) el.scrollTop = offsets.current[route.page] ?? 0
    return () => {
      if (el) offsets.current[route.page] = el.scrollTop
    }
  }, [route?.page])
  useEffect(() => {
    if (!route) return
    send({ ready: route.id, error: route.Page ? undefined : 'Layar belum tersedia: ' + route.id })
  }, [route])
  if (!route?.Page) return null
  const { id, page, trail, Overlay, Page } = route
  const active = Object.keys(roots).find((key) => roots[key].includes(page))
  function close() {
    if (route.journey && id.endsWith('-status')) navigate({ ...route, id: page, Overlay: null })
    else open(trail.at(-1) ?? page)
  }
  function finish(to, message, changes) {
    if (message) notify(message)
    open(to, changes)
  }
  return (
    <Demo.Provider value={{ ...route, open, close, data, edit, notify, finish, scroll }}>
      <div className="rd" data-id={id}>
        <div className="page" key={page}>
          <Page />
        </div>
        {active && <Dock active={active} />}
        {Overlay && <Overlay key={id} />}
        {toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </div>
    </Demo.Provider>
  )
}
