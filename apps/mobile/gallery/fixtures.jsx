// All data lives in this preview document. Reloading it also resets edits and drafts.
import { useRef, useState } from 'react'
import { QueryClient, onlineManager } from '@tanstack/react-query'
import { stillFace } from './pixels'
import { parsePatch } from '../src/features/review/patch'
import { back, go, params, send } from './rn'

export let screen = params.get('screen') || 'home'
export function selectPreview(next) {
  screen = next.screen
  params.set('journey', next.journey ?? '')
  params.set('option', next.option ?? '1')
}
const noop = () => {}
const done = async () => {}
const now = Date.now()
const minute = 60000
const iso = (minutes) => new Date(now + minutes * minute).toISOString()
const ready = { status: 'ready', refetch: done, refresh: done, dataUpdatedAt: now }
const data = (rows) => ({ ...ready, data: rows })
const person = { id: 'demo', name: 'Nara Wijaya', email: 'nara@example.test' }
const server = {
  id: 'studio',
  name: 'Studio Kecil',
  teamId: 'studio',
  origin: 'https://studio.example.test',
  user: person,
}
const list = [
  server,
  { ...server, id: 'personal', name: 'Pribadi', origin: 'https://rumah.example.test' },
]
export const servers = {
  onRemove: () => noop,
  subscribe: () => noop,
  active: () => server,
  list: () => list,
  signedIn: () => screen !== 'signed-out',
  activate: noop,
  remove: done,
}
export const apiFor = () => ({
  send: async (method, path) =>
    method === 'POST' && path.startsWith('/agent/channels?') ? { sessionId: 'team' } : undefined,
  get: async (path) =>
    path.endsWith('/runtime-move')
      ? {
          losing: [],
          impact: {
            revision: 'preview',
            from: 'Codex',
            to: 'OpenCode',
            computer: 'MacBook Pro',
            billing: 'account',
          },
        }
      : [],
})
const active = { server, api: apiFor() }
export const useServer = () => active,
  useSession = useServer
export const useServerConfig = () => data({ webUrl: server.origin })
export const keys = {
  conversation: (_, id) => ['chat', id],
  conversations: () => ['chats'],
  projects: () => ['projects'],
}
export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
export const live = { start: done }
export const useReply = () => undefined
const modelOption = {
  id: 'model',
  name: 'Model',
  kind: 'model',
  currentValue: 'gpt',
  options: [
    { value: 'gpt', name: 'GPT' },
    { value: 'mini', name: 'GPT Mini' },
  ],
}
export const useTeamQuery = ({ key }) => {
  const parts = key('studio', 'studio')
  const kind = parts[1],
    path = parts.at(-1)
  if (kind === 'model' || kind === 'runtime-model')
    return data({ status: 'ready', options: [modelOption] })
  if (kind === 'workspace-files')
    return data({
      entries: path
        ? [{ name: 'report.tsx', kind: 'file' }]
        : [
            { name: 'src', kind: 'directory' },
            { name: 'package.json', kind: 'file' },
            { name: 'README.md', kind: 'file' },
          ],
      truncated: false,
    })
  if (kind === 'workspace-file')
    return data({
      text: path.endsWith('.md')
        ? '# Studio Web'
        : path.endsWith('.json')
          ? '{"name":"studio-web"}'
          : 'export const title = "Ringkasan penjualan"',
      binary: false,
    })
  return data([
    {
      id: 'web',
      name: 'Studio Web',
      revision: 1,
      rootPath: '/studio/web',
      computer: { deviceId: 'mac', ownerId: 'demo' },
      settings: { defaultRuntimeId: 'codex' },
    },
    ...(isCodeList()
      ? [
          {
            id: 'api',
            name: 'Studio API',
            revision: 1,
            rootPath: '/studio/api',
            computer: { deviceId: 'cloud', ownerId: 'demo' },
            settings: { defaultRuntimeId: 'opencode' },
          },
        ]
      : []),
  ])
}
export const needsUpdate = () => screen === 'update'
onlineManager.setOnline(screen !== 'offline')
window.fetch = async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } })

const bots = [
  ['mochi', 'Mochi', 'peach', 'Draf peluncuran sudah siap.'],
  ['aria', 'Aria', 'sky', 'Aku sedang memeriksa angka penjualan.'],
  ['kiko', 'Kiko', 'mint', 'Tampilan laporan sudah diperbarui.'],
].map(([id, name, background, text], i) => ({
  sessionId: id,
  title: name,
  avatar: id,
  avatarBackground: background,
  runtimeId: ['remote', 'control'].includes(screen) ? 'local_demo_mac_codex_default' : 'codex',
  isOwner: true,
  lastActiveAt: iso(-2 - i * 4),
  lastMessage: { text },
  isChiefOfStaff: i === 0,
  activitySeq: i === 0 ? 2 : 0,
}))
const crew = bots.map(
  ({ sessionId: id, title: name, avatar, avatarBackground: background }, i) => ({
    id,
    name,
    face: { avatar, background },
    lead: i === 0,
    mine: false,
  }),
)
const [mochi, aria, kiko] = crew
const group = {
  sessionId: 'team',
  kind: 'channel',
  group: true,
  title: 'Tim Peluncuran',
  faces: bots.map((agent) => ({ id: agent.sessionId, name: agent.title, agent })),
  lastMessage: { text: 'Kita siap untuk hari Jumat.', from: 'Aria' },
  lastActiveAt: iso(-8),
}
const workspace = {
  projectId: 'web',
  workspaceId: 'report',
  path: '/studio/web',
  computer: { ownerId: 'demo', deviceId: 'mac' },
}
const task = {
  sessionId: 'task',
  title: 'Perbarui tampilan laporan',
  runtimeId: 'codex',
  agentRuntime: 'codex',
  parentSessionId: 'kiko',
  lastActiveAt: iso(-14),
  activitySeq: 3,
  isOwner: true,
  taskMode: 'code',
  workspace,
}
const running = {
  ...task,
  sessionId: 'analysis',
  title: 'Rekap penjualan minggu ini',
  parentSessionId: 'aria',
  taskMode: 'chat',
  workspace: undefined,
  activeRun: { startedAt: iso(-4) },
  runtimeState: { state: 'active', tools: [{ kind: 'read' }] },
}
const rows = [
  ...bots,
  group,
  task,
  running,
  {
    ...task,
    sessionId: 'chart',
    title: 'Tambahkan filter periode',
    activitySeq: 0,
    activeRun: { startedAt: iso(-9) },
  },
  {
    ...task,
    sessionId: 'export',
    title: 'Ekspor laporan ke PDF',
    projectOrganization: { settledAt: iso(-40) },
  },
]
const devices = [
  { deviceId: 'mac', label: 'MacBook Pro', online: true },
  {
    deviceId: 'cloud',
    label: 'Studio Cloud',
    online: false,
    box: { state: 'paused' },
    access: 'owner',
  },
]
export const useDevices = () => data(screen === 'empty' ? [] : devices)
export const useConversations = () =>
  screen === 'loading'
    ? {}
    : screen === 'error'
      ? { isError: true, refetch: done }
      : data(['empty', 'welcome'].includes(screen) ? [] : isCodeList() ? codeRows : rows)
export const useRoutines = () => data([])
export const useWake = () => ({ waking: new Set(), wake: done })
export const useArchive = () => {
  const [hidden, set] = useState(new Set())
  return { hidden, archive: (row) => set(new Set([...hidden, row.id])) }
}
export const useRecent = () => {
  const [list, set] = useState(['laporan', 'Aria'])
  return { list, remember: noop, clear: () => set([]) }
}

const decision = {
  key: 'question:1',
  source: 'question',
  sessionId: 'mochi',
  teamId: 'studio',
  bot: { name: 'Mochi', ...mochi.face },
  title: 'Kapan pengumumannya dikirim?',
  detail: 'Draf untuk pelanggan sudah siap. Pilih waktu pengiriman.',
  askedAt: now - 4 * minute,
  destructive: false,
  swipe: { approve: false, deny: false, snooze: true },
  request: { options: ['Hari ini, pukul 16.00', 'Besok, pukul 09.00', 'Simpan sebagai draf'] },
}
const permission = {
  ...decision,
  key: 'permission:1',
  source: 'command',
  title: 'Jalankan pemeriksaan',
  detail: 'Periksa perubahan sebelum ditinjau.',
  request: undefined,
  permission: { kind: 'execute', command: 'bun run check', title: 'Periksa perubahan' },
  swipe: { approve: true, deny: true, snooze: false },
}
const isCodeList = () =>
  ['code', 'code-search', 'code-filter', 'code-swipe', 'new-code'].includes(screen)
const codePermission = {
  ...permission,
  sessionId: 'verify',
  bot: { name: kiko.name, ...kiko.face },
}
const codeRows = [
  ...rows,
  {
    ...task,
    sessionId: 'verify',
    title: 'Verifikasi angka pendapatan',
    lastActiveAt: iso(-2),
    runtimeState: { requests: [{ kind: 'execute' }] },
  },
  ...['Perbaiki tes ekspor CSV', 'Sinkronkan skema pesanan'].map((title, i) => ({
    ...task,
    sessionId: 'snoozed-' + i,
    title,
    workspace: {
      ...workspace,
      projectId: 'api',
      path: '/studio/api',
      computer: { ownerId: 'demo', deviceId: 'cloud' },
    },
    projectOrganization: { snoozedUntil: iso(360) },
    lastActiveAt: iso(-60 * (i + 1)),
  })),
  {
    ...task,
    sessionId: 'speed',
    title: 'Percepat halaman pelanggan',
    projectOrganization: { settledAt: iso(-120) },
    lastActiveAt: iso(-120),
  },
]
const signin = {
  ...decision,
  key: 'signin:1',
  source: 'signin',
  detail: 'Mochi perlu membaca laporan bulanan. Izin hanya berlaku untuk permintaan ini.',
  swipe: { approve: false, deny: true, snooze: false },
  request: undefined,
  signIn: {
    origin: 'https://studio.example.test',
    purpose: 'Baca laporan bulanan',
    device: 'MacBook Pro',
    available: true,
    accounts: [{ id: 'demo', name: 'Studio', maskedUsername: 'na•••@example.test' }],
  },
}
export function useDecisions() {
  const [decisions, set] = useState(() => {
    if (
      [
        'welcome',
        'empty',
        'cleared',
        'result',
        'setup',
        'read-only',
        'picture',
        'viewer',
        'failed',
        'attached',
        'reply',
        'hold',
        'add',
        'access',
      ].includes(screen)
    )
      return []
    if (isCodeList()) return [codePermission]
    if (screen === 'permission') return [codePermission]
    if (screen === 'plan')
      return [
        {
          ...decision,
          source: 'plan',
          title: 'Setujui rencana peluncuran?',
          detail: 'Siapkan pengumuman, periksa tautan, lalu simpan draf untuk ditinjau.',
          request: undefined,
          swipe: permission.swipe,
        },
      ]
    if (screen === 'danger')
      return [
        {
          ...permission,
          permission: { ...permission.permission, command: 'git clean -fd preview-cache/' },
          destructive: true,
          swipe: { ...permission.swipe, approve: false },
        },
      ]
    if (screen === 'multi')
      return [
        {
          ...decision,
          title: 'Kanal mana yang akan dipakai?',
          detail: 'Pilih satu atau beberapa kanal.',
          request: { multiSelect: true, options: ['Email', 'Blog', 'Media sosial'] },
        },
      ]
    if (screen === 'signin') return [signin]
    if (
      ['home', 'document', 'servers', 'offline', 'drawer', 'new-chat', 'compose'].includes(screen)
    )
      return [
        {
          ...decision,
          detail:
            '# Draf pengumuman Studio\n\nHai, kini kamu bisa langsung melihat penjualan dan jumlah pesanan setiap minggu di Studio.\n\n## 128 pelanggan aktif\n\nBuka Laporan, lalu pilih periode yang ingin kamu lihat. Semua angka tersedia dalam satu tampilan.',
        },
      ]
    return [decision]
  })
  return {
    decisions,
    waiting: decisions,
    failed: {},
    answer: (item, choice) => {
      set(decisions.filter((d) => d.key !== item.key))
      if (screen === 'decision')
        send({ answered: true, option: item.request.options.indexOf(choice?.choices?.[0]) })
    },
    settle: noop,
    undo: () => {
      set([decision])
      return true
    },
  }
}
export const useFullAccess = (id) => {
  const [on, set] = useState(false)
  return { known: !!id, on, set: async (value) => set(value) }
}
const message = (text, mine, i, bot = mochi) => ({
  id: String(i),
  at: now - (12 - i) * minute,
  mine,
  role: mine ? 'user' : 'assistant',
  sender: mine ? undefined : bot,
  parts: [{ type: 'text', text }],
})
const posts = [
  message('Tolong buat pengumuman peluncuran Studio untuk pelanggan kita.', true, 1),
  message('Aku siapkan versi singkat untuk email. Apa yang ingin kamu tonjolkan?', false, 2),
  message('Fokus ke laporan mingguan dan cara mencobanya. Pakai bahasa yang santai.', true, 3),
  message(
    'Draf sudah siap. Aku tambahkan tautan ke laporan contoh dan tombol untuk mulai mencoba.',
    false,
    4,
  ),
]
export function useChat(id) {
  const team = id === 'team',
    code = id === 'task'
  const bot = code ? kiko : (crew.find((b) => b.id === id) ?? mochi)
  const chat = {
    id,
    kind: team ? 'group' : code ? 'task' : 'bot',
    title: team ? group.title : code ? task.title : bot.name,
    botId: team ? undefined : bot.id,
    members: team ? crew : [bot],
    canWrite: screen !== 'read-only',
    archived: false,
    needsSetup: screen === 'setup',
    code,
    progress: screen === 'task' ? 'Siap ditinjau' : undefined,
    device: { name: 'MacBook Pro', online: true },
  }
  const [messages, set] = useState(() => {
    if (
      ['home', 'document', 'servers', 'offline', 'drawer', 'new-chat', 'compose'].includes(screen)
    )
      return [
        message(
          '# Pagi, Nara.\n\nDraf pengumuman Studio sudah siap. Aku juga minta Kiko memperbarui tampilan laporan mingguan.',
          false,
          1,
        ),
        {
          ...message('', false, 2),
          parts: [
            {
              type: 'notice',
              code: 'delegated',
              name: mochi.name,
              fromFace: mochi.face,
              toFace: kiko.face,
              target: kiko.name,
              sessionId: task.sessionId,
            },
          ],
        },
      ]
    if (screen === 'events')
      return [
        message('Bagaimana progresnya?', true, 1),
        ...['runtime_moved', 'settings_changed', 'delegated'].map((code, i) => ({
          ...message('', false, 2 + i),
          parts: [
            {
              type: 'notice',
              code,
              name: aria.name,
              target: ['MacBook Pro', 'GPT', task.title][i],
              sessionId: i === 2 ? task.sessionId : undefined,
            },
          ],
        })),
        message('Laporan sudah siap.', false, 5, aria),
      ]
    if (screen === 'result')
      return [
        ...posts,
        message(
          [
            'Pengumuman sudah terjadwal untuk hari ini pukul 16.00.',
            'Pengumuman sudah terjadwal untuk besok pukul 09.00.',
            'Draf sudah disimpan dan belum dikirim.',
          ][params.get('option') ?? 1] ??
            'Pilihanmu sudah dicatat. Draf pengumuman sudah diperbarui.',
          false,
          5,
        ),
      ]
    if (['picture', 'viewer'].includes(screen))
      return [
        message('Tunjukkan avatar Mochi yang baru.', true, 1),
        {
          ...message('Ini pratinjaunya.', false, 2),
          parts: [
            {
              type: 'file',
              groupId: 'preview',
              fileName: 'Mochi.png',
              mediaType: 'image/png',
              size: 14280,
            },
          ],
        },
      ]
    if (screen === 'failed')
      return [
        ...posts,
        {
          ...message('Kirim pratinjau ke aku dulu.', true, 5),
          draft: { state: 'failed', files: [] },
        },
      ]
    if (team)
      return [
        message('@Aria, berapa pelanggan yang sudah mencoba Studio?', true, 1),
        message('Ada 128 pelanggan aktif minggu ini.', false, 2, aria),
        message('Kita siap untuk hari Jumat.', false, 3, mochi),
        ...(['delegation', 'team', 'group-status'].includes(screen)
          ? [
              {
                ...message('', false, 4),
                parts: [
                  {
                    type: 'notice',
                    code: 'delegated',
                    name: mochi.name,
                    target: kiko.name,
                    fromFace: mochi.face,
                    toFace: kiko.face,
                    sessionId: task.sessionId,
                  },
                ],
              },
            ]
          : []),
      ]
    if (code) {
      const answer = message(
        'Perubahan sudah siap ditinjau. Total pesanan sekarang tampil di samping pendapatan.',
        false,
        2,
        kiko,
      )
      if (screen === 'task')
        answer.parts.unshift(
          ...['read', 'edit', 'test'].map((toolName, i) => ({
            type: 'tool',
            toolCallId: String(i),
            toolName,
            state: 'output-available',
          })),
        )
      return [message('Perbarui ringkasan penjualan di halaman laporan.', true, 1), answer]
    }
    return bot === mochi
      ? posts
      : [
          message('Bagaimana progresnya?', true, 1),
          message(bots.find((row) => row.sessionId === bot.id).lastMessage.text, false, 2, bot),
        ]
  })
  const [busy, run] = useState(
    ['aria', 'run', 'queue', 'group-status', 'code-status'].includes(screen),
  )
  const [queue, enqueue] = useState(
    screen === 'queue' ? [{ id: 'q', text: 'Sertakan ringkasan per kota.', mine: true }] : [],
  )
  const runs = busy
    ? [
        {
          sessionId: id,
          name: bot.name,
          face: bot.face,
          startedAt: now - 3 * minute,
          canStop: true,
          canSteer: true,
          asks: false,
          steps: [
            { id: '1', kind: 'read', label: 'Membaca laporan penjualan', state: 'done' },
            { id: '2', kind: 'think', label: 'Merangkum tren mingguan', state: 'running' },
          ],
        },
      ]
    : []
  return {
    ...ready,
    chat,
    posts: messages,
    older: { more: false },
    runs,
    queue,
    markRead: noop,
    stop: async () => run(false),
    steer: done,
    unqueue: async () => enqueue([]),
    send: async ({ text, reply, files }) => {
      const post = message(text, true, messages.length + 1)
      post.parts.push(...files.map((file) => ({ ...file, type: 'file' })))
      set([...messages, { ...post, reply }])
    },
    retry: () => set(posts),
    discard: () => set(posts),
  }
}

export function useConnect() {
  const [email, setEmail] = useState(person.email)
  return {
    step: screen === 'code-entry' ? 'code' : screen,
    host: 'studio.example.test',
    email,
    setEmail,
    providers: ['google', 'apple'],
    go,
    back,
    clear: noop,
    fail: noop,
    granted: { user: person },
    welcome: { bots: crew.map((b) => ({ id: b.id, name: b.name, ...b.face })), computers: 2 },
    open: () => go('email'),
    scan: () => go('confirm'),
    social: () => go('confirm'),
    password: () => go('second'),
    sendCode: () => go('code-entry'),
    enterCode: () => go('ready'),
    second: () => go('ready'),
    accept: () => go('ready'),
    refuse: back,
  }
}
const words = 'Tolong buat pengumuman peluncuran Studio untuk pelanggan kita.'
export const prepare = done,
  access = async () => 'yes',
  askAccess = access
export function listen(_, events) {
  events.start()
  events.text(words)
  return { cancel: noop, finish: async () => words, stop: async () => words }
}
export const MAX_FILE_BYTES = 104857600,
  outbox = { add: done }

const home = {
  id: 'mac',
  name: 'MacBook Pro',
  kind: 'mac',
  awake: true,
  cpu: 0.29,
  memory: 0.56,
  tasks: 2,
  screen: { runtimeId: 'mac' },
  runtimes: [
    { id: 'codex', name: 'Codex', provider: 'codex', signIn: 'signedIn' },
    { id: 'opencode', name: 'OpenCode', provider: 'opencode', signIn: 'signedIn' },
  ],
}
const routine = {
  routineId: 'sales',
  title: 'Rekap penjualan harian',
  bot: aria,
  chat: 'aria',
  canManage: true,
  at: now + 45 * minute,
  paused: false,
}
const goals = [
  {
    id: 'growth',
    progress: '128 dari 200 pelanggan',
    fraction: 128 / 200,
    title: 'Capai 200 pelanggan aktif',
    state: 'running',
    bot: mochi,
    sessionId: 'mochi',
    nextCheckAt: now + 60 * minute,
  },
  {
    id: 'speed',
    progress: 'Optimalkan ringkasan penjualan',
    title: 'Kurangi waktu muat laporan',
    state: 'paused',
    bot: kiko,
    sessionId: 'kiko',
  },
]
export const useGoalRows = () => ({ ...ready, goals })
export const useToday = () => ({
  ...ready,
  past: [
    {
      ...routine,
      routineId: 'inbox',
      title: 'Ringkas email masuk',
      bot: mochi,
      at: now - 50 * minute,
      state: 'done',
    },
  ],
  coming: [
    routine,
    {
      ...routine,
      routineId: 'bugs',
      title: 'Periksa laporan masalah',
      bot: kiko,
      at: now + 140 * minute,
    },
    {
      ...routine,
      routineId: 'plan',
      title: 'Rencana minggu depan',
      bot: mochi,
      paused: true,
      at: undefined,
    },
  ],
})
export const pause = done,
  runNow = done,
  stopGoal = done,
  pauseGoal = done,
  resumeGoal = done
const boards = [
  { id: 'studio', name: 'Peluncuran Studio' },
  { id: 'team', name: 'Operasional tim' },
]
const columns = ['Rencana', 'Dikerjakan', 'Selesai'].map((name, index) => ({
  id: String(index),
  name,
  autoStart: false,
  cards: ['Siapkan email peluncuran', 'Susun laporan mingguan', 'Perbarui halaman bantuan']
    .slice(index)
    .map((title, i) => ({
      id: index + '-' + i,
      key: 'STU-' + (24 - index * 3 - i),
      title,
      bot: crew[i],
      state: ['idle', 'running', 'done'][index],
      column: String(index),
      board: 'studio',
      chat: 'mochi',
    })),
}))
export function useBoard() {
  const [board, choose] = useState('studio')
  return { ...ready, boards, board, columns, canMove: true, choose }
}
export const firstColumn = () => 0,
  useCardChat = (card) => card?.chat,
  moveCard = async () => ({ run: null, revision: 2 })
export const useBotPage = () => ({
  ...ready,
  bot: {
    ...mochi,
    state: 'idle',
    computer: { ...home, kind: 'study' },
    runtime: home.runtimes[0],
    model: 'GPT',
    instructions: 'Bantu Nara merencanakan peluncuran dan menyiapkan laporan mingguan.',
    goals,
    routines: [{ ...routine, id: 'sales', on: true }],
    canEdit: true,
    canArchive: true,
    screen: { sessionId: 'mochi' },
  },
})
export const useCreateBot = () => async () => 'mochi'
export const renameBot = done,
  setFace = done,
  setInstructions = done,
  archiveBot = done

export const useAccount = () => ({
  ...ready,
  person,
  role: 'ADMINISTRATOR',
  teamName: server.name,
  signOut: done,
  sendDeletionCode: done,
  reauth: done,
  requestDeletion: done,
})
export const useComputers = () => ({
  ...ready,
  rows: [
    home,
    {
      ...home,
      id: 'cloud',
      name: 'Studio Cloud',
      tasks: 0,
      screen: undefined,
      kind: 'cloud',
      awake: false,
      canWake: true,
      runtimes: [],
    },
  ],
})
export const canStartBot = () => true
export const useMembers = () => ({
  ...ready,
  rows: [
    { ...person, role: 'ADMINISTRATOR', isYou: true },
    { id: 'ayu', name: 'Ayu Pratama', role: 'EDITOR', canRemove: true },
  ],
  pending: [
    {
      id: 'guest',
      email: 'dita@example.test',
      role: 'VIEWER',
      invitedAt: iso(-108),
      canCancel: true,
    },
  ],
  canInvite: true,
  remove: done,
  cancel: done,
  invite: async () => ({ link: server.origin, emailSent: true }),
})
export const useSecurity = () => ({
  ...ready,
  rows: [
    { id: 'phone', client: 'Ngertiin Mobile', current: true },
    { id: 'mac', client: 'MacBook Pro', lastUsedAt: iso(-20), city: 'Makassar' },
  ],
  signOutDevice: done,
})
export const deviceName = (row) => row.client
export const useUsage = () => ({
  ...ready,
  meters: [{ id: 'codex', provider: 'codex', name: 'Codex', share: 0.37, resetsAt: iso(180) }],
  week: [14, 25, 31, 16, 34, 18, 28].map((n, i) => ({
    at: now - (6 - i) * 86400000,
    tokens: n * 1000,
  })),
})
export const useLogins = () => ({
  ...ready,
  rows: [
    {
      id: 'demo',
      name: 'Studio',
      site: 'studio.example.test',
      account: 'na•••@example.test',
      computer: home.name,
    },
  ],
})
export const previewText = async (_, name) =>
  name.endsWith('.md')
    ? '# Ringkasan minggu ini\n\nLaporan mingguan kini tersedia untuk 128 pelanggan aktif.\n\nBuka Laporan, lalu pilih periode untuk melihat penjualan dan jumlah pesanan di Studio.'
    : undefined
export const useFiles = () => ({
  ...ready,
  rows: ['Laporan mingguan.pdf', 'Daftar pelanggan.csv', 'Catatan peluncuran.md'].map(
    (name, i) => ({
      id: String(i),
      name,
      createdAt: iso(-15 - i * 980),
      size: i === 2 ? 167 : 187250 + i * 8000,
      type: 'text/plain',
    }),
  ),
  open: async () => 'file:///studio/preview.md',
})
export const useMemory = (scope) => ({
  ...ready,
  rows: [
    {
      id: '1',
      title: scope === 'personal' ? 'Preferensi bahasa' : 'Jadwal rapat',
      text:
        scope === 'personal'
          ? 'Gunakan bahasa Indonesia yang ringkas.'
          : 'Rapat mingguan setiap Senin pagi.',
      updatedAt: iso(-92),
    },
  ],
  canForget: true,
  forget: done,
  restore: done,
})
export const useMarket = (text) => ({
  ...ready,
  apps: {
    ...ready,
    canConnect: true,
    rows: ['Google Drive', 'Gmail', 'Slack']
      .filter((name) => name.toLowerCase().includes(text.toLowerCase()))
      .map((name, i) => ({ id: name, name, state: i ? 'available' : 'connected' })),
  },
  skills: {
    ...ready,
    rows: [
      {
        id: 'research',
        name: 'Riset pasar',
        description: 'Rangkum tren dan temukan referensi.',
        canRemove: true,
      },
    ],
  },
  removeSkill: done,
  connectApp: async () => ({ refresh: done }),
})
export const useAudit = () => ({
  ...ready,
  rows: [
    {
      id: '1',
      at: iso(-10),
      actor: person.name,
      chat: 'Tim Peluncuran',
      text: 'Mengundang anggota',
    },
    { id: '2', at: iso(-135), actor: 'Mochi', text: 'Membuat laporan' },
  ],
})
export const said = (row) => row.text

const path = 'src/summary.tsx'
export const review = {
  ...ready,
  revision: 'demo',
  hasRemote: true,
  branch: 'feature/summary',
  base: 'main',
  expectedWorkspace: workspace,
  files: [{ path, change: 'changed', added: 2, removed: 1, binary: false }],
}
export const useReview = () => review
const hunks = parsePatch(
  path,
  '@@ -12,4 +12,5 @@\n export function Summary({ report }) {\n-  return <Total value={report.sales} />\n+  const { sales, orders } = report\n+  return <Total value={sales} orders={orders} />\n }',
)
export const usePatches = () => ({ patches: [{ status: 'ready', hunks }], again: noop })
export class ShipError extends Error {}
export const ship = async () => ({ url: 'https://studio.example.test/review/42' })
export function useRemote() {
  const [state, set] = useState(screen === 'control' ? 'human' : 'watching')
  const remote = useRef({
    onFrame: noop,
    forward: noop,
    send: noop,
    ask: () => set('human'),
    release: () => set('watching'),
  })
  return { remote, state: { state }, round: 0, again: noop }
}
export function connectTerminal(_, events) {
  queueMicrotask(() => events.state({ state: 'open' }))
  return {
    terminalId: () => 'demo',
    input: noop,
    resize: noop,
    close: noop,
    terminate: () => events.state({ state: 'ended' }),
  }
}
export const download = async () => stillFace('mochi', 384)

export const useFilePatch = () => ({ status: 'ready', hunks })

export {
  bots,
  crew,
  group,
  rows,
  task,
  devices,
  decision,
  words,
  posts,
  boards,
  columns,
  goals,
  person,
  server,
  hunks,
}
