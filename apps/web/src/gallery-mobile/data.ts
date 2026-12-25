// Sample workspace for the mobile prototype. Nothing here calls the real API.
import type { AgentProvider } from '../types/runtime'

export type BotState = 'working' | 'asks' | 'idle'
export type Bot = {
  id: string
  name: string
  role: string
  look: string
  tint: string
  provider: AgentProvider
  computer: string
  state: BotState
  doing: string
}

const look = (seed: string, parts: string) => `pixel-v1:${seed}:${parts}`

export const bots: Bot[] = [
  {
    id: 'mochi',
    name: 'Mochi',
    role: 'Chief of Staff',
    look: look('mochi', 'cat:peach:dot:idle:none:1:0'),
    tint: 'peach',
    provider: 'claude-code',
    computer: 'mac',
    state: 'working',
    doing: 'Menyusun briefing sore',
  },
  {
    id: 'aria',
    name: 'Aria',
    role: 'Rilis & kode',
    look: look('aria', 'bunny:aqua:happy:idle:none:1:0'),
    tint: 'sky',
    provider: 'codex',
    computer: 'mac',
    state: 'asks',
    doing: 'Menunggu izin menjalankan migrasi',
  },
  {
    id: 'luna',
    name: 'Luna',
    role: 'Riset',
    look: look('luna', 'ghost:lavender:tall:idle:none:1:0'),
    tint: 'lilac',
    provider: 'claude-code',
    computer: 'cloud',
    state: 'working',
    doing: 'Membaca 4 makalah',
  },
  {
    id: 'maya',
    name: 'Maya',
    role: 'Biaya & operasi',
    look: look('maya', 'mushroom:rose:dot:idle:none:1:0'),
    tint: 'rose',
    provider: 'opencode',
    computer: 'cloud',
    state: 'idle',
    doing: 'Cek berikutnya 16.00',
  },
  {
    id: 'pico',
    name: 'Pico',
    role: 'QA',
    look: look('pico', 'onigiri:matcha:dot:idle:none:1:0'),
    tint: 'sage',
    provider: 'codex',
    computer: 'box',
    state: 'idle',
    doing: 'Siap menguji build berikutnya',
  },
]
export const botOf = (id: string) => bots.find((bot) => bot.id === id) ?? bots[0]

export type Computer = {
  id: string
  name: string
  kind: string
  awake: boolean
  cpu: number
  memory: string
  runtimes: { provider: AgentProvider; name: string; state: string }[]
}
export const computers: Computer[] = [
  {
    id: 'mac',
    name: 'MacBook Andra',
    kind: 'Mac milikmu',
    awake: true,
    cpu: 38,
    memory: '11,2 dari 18 GB',
    runtimes: [
      { provider: 'codex', name: 'Codex', state: 'ChatGPT Plus · kuota 62%' },
      { provider: 'claude-code', name: 'Claude Code', state: 'Claude Max · kuota 41%' },
    ],
  },
  {
    id: 'cloud',
    name: 'Cloud computer',
    kind: 'Milik pribadi di server',
    awake: true,
    cpu: 12,
    memory: '1,9 dari 4 GB',
    runtimes: [
      { provider: 'claude-code', name: 'Claude Code', state: 'Claude Max · kuota 41%' },
      { provider: 'opencode', name: 'OpenCode', state: 'API key tim' },
    ],
  },
  {
    id: 'box',
    name: 'Studio Box',
    kind: 'Linux kantor',
    awake: false,
    cpu: 0,
    memory: 'Tidur sejak 11.20',
    runtimes: [{ provider: 'codex', name: 'Codex', state: 'Perlu masuk lagi' }],
  },
]

export type Decision = {
  id: string
  bot: string
  kind: 'command' | 'danger' | 'question' | 'plan' | 'login'
  title: string
  detail: string
  where: string
  command?: string
  options?: string[]
  steps?: string[]
}
export const decisions: Decision[] = [
  {
    id: 'd1',
    bot: 'aria',
    kind: 'command',
    title: 'Jalankan migrasi di staging?',
    detail: 'Menambah kolom pada tabel sesi. Bisa dibatalkan dengan migrasi balik.',
    where: 'MacBook Andra · ngerti.in',
    command: 'bun run db:migrate --env staging',
  },
  {
    id: 'd2',
    bot: 'luna',
    kind: 'question',
    title: 'Laporan ini mencakup Q3 atau Q4?',
    detail: 'Data Q4 baru lengkap sampai 20 Desember.',
    where: 'Task · Riset harga pesaing',
    options: ['Q3 saja', 'Q4 sampai 20 Des', 'Keduanya, dibandingkan'],
  },
  {
    id: 'd3',
    bot: 'mochi',
    kind: 'plan',
    title: 'Rencana rilis 0.3 sudah siap',
    detail: 'Aria mengerjakan, Pico memeriksa. Selesai kira-kira besok siang.',
    where: 'Goal · Rilis 0.3 tanpa regresi',
    steps: [
      'Bekukan cabang rilis',
      'Uji onboarding di Mac bersih',
      'Tulis catatan rilis',
      'Kirim draf untuk kamu baca',
    ],
  },
  {
    id: 'd4',
    bot: 'maya',
    kind: 'login',
    title: 'Masuk ke dasbor Hetzner?',
    detail: 'Untuk mengambil tagihan Desember. Bot tidak melihat kata sandinya.',
    where: 'console.hetzner.cloud',
  },
  {
    id: 'd5',
    bot: 'aria',
    kind: 'danger',
    title: 'Hapus folder build lama?',
    detail: 'Menghapus 14,2 GB. Tidak bisa dikembalikan.',
    where: 'MacBook Andra · ngerti.in',
    command: 'rm -rf apps/desktop/target',
  },
]

export type Message = {
  id: string
  from: string
  text: string
  time: string
  reply?: string
  file?: { name: string; size: string }
  queued?: boolean
  decision?: string
}
export type Thread = { id: string; title: string; members: string[]; kind: 'bot' | 'group' }
export const threads: Thread[] = [
  { id: 'mochi', title: 'Mochi', members: ['mochi'], kind: 'bot' },
  { id: 'rilis', title: 'Ruang rilis', members: ['aria', 'pico', 'mochi'], kind: 'group' },
  { id: 'aria', title: 'Aria', members: ['aria'], kind: 'bot' },
  { id: 'luna', title: 'Luna', members: ['luna'], kind: 'bot' },
  { id: 'maya', title: 'Maya', members: ['maya'], kind: 'bot' },
  { id: 'pico', title: 'Pico', members: ['pico'], kind: 'bot' },
]
export const messages: Record<string, Message[]> = {
  mochi: [
    {
      id: 'm1',
      from: 'mochi',
      time: '08.30',
      text: 'Pagi! Semalam Aria menggabungkan 3 PR dan Maya menemukan biaya cloud naik 18%.',
    },
    { id: 'm2', from: 'me', time: '08.41', text: 'Naiknya dari mana?' },
    {
      id: 'm3',
      from: 'mochi',
      time: '08.42',
      reply: 'Naiknya dari mana?',
      text: 'Dua volume lama masih menyala. Maya sudah membuat laporannya, belum ada yang dihapus.',
      file: { name: 'Biaya-Desember.pdf', size: '4 halaman · 212 KB' },
    },
    { id: 'm4', from: 'me', time: '14.02', text: 'Oke. Siapkan briefing sore, singkat saja.' },
  ],
  aria: [
    { id: 'a1', from: 'me', time: '13.10', text: 'Siapkan migrasi sesi untuk staging.' },
    {
      id: 'a2',
      from: 'aria',
      time: '13.24',
      text: 'Migrasi sudah lolos uji lokal. Tinggal dijalankan di staging.',
    },
    { id: 'a3', from: 'aria', time: '13.24', text: '', decision: 'd1' },
  ],
  luna: [
    {
      id: 'l1',
      from: 'luna',
      time: '12.05',
      text: 'Empat makalah cocok dengan topikmu. Ringkasannya aku kirim sebelum jam 5.',
    },
  ],
  maya: [
    {
      id: 'y1',
      from: 'maya',
      time: 'Kemarin',
      text: 'Tagihan bulan ini Rp1.284.000, naik 18% dari November.',
    },
  ],
  pico: [
    {
      id: 'p1',
      from: 'pico',
      time: 'Sen',
      text: 'Semua 214 uji lolos di build 0.2.9.',
    },
  ],
  rilis: [
    { id: 'r1', from: 'aria', time: '13.40', text: 'Cabang rilis sudah kubuat dari main.' },
    {
      id: 'r2',
      from: 'pico',
      time: '13.46',
      text: 'Onboarding di Mac bersih lolos, kecuali izin mikrofon belum diminta.',
    },
    { id: 'r3', from: 'me', time: '13.50', text: '@Aria tolong perbaiki izin mikrofonnya dulu' },
    { id: 'r4', from: 'aria', time: '13.51', text: 'Siap, kukerjakan di Task terpisah.' },
  ],
}

export const runSteps = [
  'Membaca 12 PR yang digabung hari ini',
  'Mengecek kalender besok',
  'Bertanya ke Maya soal biaya',
  'Menulis briefing',
]
