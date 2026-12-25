// Code, Board, Goals, Routine and account samples.
import type { AgentProvider } from '../types/runtime'

export type CodeTask = {
  id: string
  title: string
  project: string
  branch: string
  provider: AgentProvider
  status: 'review' | 'working' | 'snoozed' | 'settled'
  note: string
  add: number
  del: number
}
export const codeTasks: CodeTask[] = [
  {
    id: 't1',
    title: 'Minta izin mikrofon saat onboarding',
    project: 'ngerti.in',
    branch: 'fix/mic-permission',
    provider: 'codex',
    status: 'review',
    note: '3 perubahan siap kamu baca',
    add: 31,
    del: 8,
  },
  {
    id: 't2',
    title: 'Percepat daftar chat panjang',
    project: 'ngerti.in',
    branch: 'perf/chat-list',
    provider: 'claude-code',
    status: 'working',
    note: 'Menjalankan uji, 41 dari 214',
    add: 122,
    del: 64,
  },
  {
    id: 't3',
    title: 'Ganti gambar kartu di beranda',
    project: 'studio-web',
    branch: 'feat/cards',
    provider: 'opencode',
    status: 'snoozed',
    note: 'Bangun lagi besok 09.00',
    add: 12,
    del: 3,
  },
  {
    id: 't4',
    title: 'Perbaiki tautan rusak di dokumentasi',
    project: 'ngerti.in',
    branch: 'docs/links',
    provider: 'codex',
    status: 'settled',
    note: 'PR #218 digabung',
    add: 9,
    del: 9,
  },
]

export type Line = { kind: '+' | '-' | ' '; no: number; text: string }
export type Hunk = { file: string; about: string; lines: Line[] }
const line = (kind: Line['kind'], no: number, text: string): Line => ({ kind, no, text })

export const hunks: Hunk[] = [
  {
    file: 'permissions.ts',
    about: 'Mikrofon masuk ke daftar izin yang diminta di awal',
    lines: [
      line(' ', 14, 'const REQUIRED = ['),
      line(' ', 15, "  'accessibility',"),
      line('-', 16, "  'screen',"),
      line('+', 16, "  'screen-recording',"),
      line('+', 17, "  'microphone',"),
      line(' ', 18, '] as const'),
    ],
  },
  {
    file: 'MacPermissions.tsx',
    about: 'Pengguna bisa melewati mikrofon dan mengaturnya nanti',
    lines: [
      line(' ', 52, 'function next() {'),
      line('-', 53, '  if (!granted) return'),
      line('+', 53, '  if (!granted && step.optional) {'),
      line('+', 54, '    remember(step.id)'),
      line('+', 55, '    return advance()'),
      line('+', 56, '  }'),
      line(' ', 57, '  advance()'),
      line(' ', 58, '}'),
    ],
  },
  {
    file: 'permissions.test.ts',
    about: 'Uji baru: melewati mikrofon tetap menyelesaikan onboarding',
    lines: [
      line('+', 88, "test('skips the microphone', () => {"),
      line('+', 89, '  const flow = start()'),
      line('+', 90, "  flow.skip('microphone')"),
      line('+', 91, '  assert.equal(flow.done, true)'),
      line('+', 92, '})'),
    ],
  },
]

export type Ticket = { id: string; title: string; column: number; bot: string; state: string }
export const columns = ['Todo', 'Dikerjakan', 'Ditinjau', 'Selesai']
export const tickets: Ticket[] = [
  { id: 'NGT-41', title: 'Kosongkan volume lama', column: 0, bot: 'maya', state: 'Siap mulai' },
  {
    id: 'NGT-44',
    title: 'Halaman status publik',
    column: 0,
    bot: 'aria',
    state: 'Menunggu NGT-38',
  },
  { id: 'NGT-38', title: 'Izin mikrofon di onboarding', column: 1, bot: 'aria', state: 'Berjalan' },
  { id: 'NGT-40', title: 'Riset harga pesaing', column: 1, bot: 'luna', state: 'Perlu kamu' },
  { id: 'NGT-36', title: 'Uji build 0.2.9', column: 2, bot: 'pico', state: 'Dicek Mochi' },
  {
    id: 'NGT-31',
    title: 'Laporan biaya Desember',
    column: 3,
    bot: 'maya',
    state: '1 file dikirim',
  },
]

export type Goal = { id: string; title: string; bot: string; state: string; next: string }
export const goals: Goal[] = [
  {
    id: 'g1',
    title: 'Rilis 0.3 tanpa regresi',
    bot: 'mochi',
    state: 'Aktif',
    next: 'Cek berikutnya 15.30',
  },
  {
    id: 'g2',
    title: 'Biaya cloud di bawah Rp1,2 juta',
    bot: 'maya',
    state: 'Terhambat',
    next: 'Menunggu login Hetzner',
  },
  {
    id: 'g3',
    title: 'Pantau makalah tentang agen',
    bot: 'luna',
    state: 'Menunggu',
    next: 'Cek berikutnya besok 08.00',
  },
]

export type Routine = {
  id: string
  at: string
  title: string
  bot: string
  result?: string
  failed?: boolean
}
export const routines: Routine[] = [
  { id: 'r1', at: '08.30', title: 'Briefing pagi', bot: 'mochi', result: '2 kabar, 1 pertanyaan' },
  {
    id: 'r2',
    at: '11.00',
    title: 'Uji malam di Studio Box',
    bot: 'pico',
    result: 'Komputer tidur',
    failed: true,
  },
  { id: 'r3', at: '13.00', title: 'Cek kesehatan layanan', bot: 'maya', result: 'Semua normal' },
  { id: 'r4', at: '16.00', title: 'Cek biaya cloud', bot: 'maya' },
  { id: 'r5', at: '17.00', title: 'Ringkasan makalah', bot: 'luna' },
  { id: 'r6', at: '18.00', title: 'Briefing sore', bot: 'mochi' },
]

export type Item = {
  title: string
  note: string
  logo?: string
  section?: string
  on?: boolean
  action?: string
}
export const lists = {
  memory: {
    title: 'Memori',
    intro: 'Hal yang diingat Bot tentang kamu dan tim. Geser untuk melupakan.',
    items: [
      {
        title: 'Suka jawaban singkat, langsung ke inti',
        note: 'Mochi · pribadi',
        section: 'Tentang kamu',
      },
      {
        title: 'Jangan kirim kabar setelah jam 18.00',
        note: 'Mochi · pribadi',
        section: 'Tentang kamu',
      },
      { title: 'Rilis selalu dari main, hari Selasa', note: 'Aria · tim', section: 'Tentang tim' },
      { title: 'Laporan keuangan memakai Rupiah', note: 'Maya · tim', section: 'Tentang tim' },
    ],
  },
  files: {
    title: 'File',
    intro: 'Semua yang dibuat atau diterima Bot kamu.',
    items: [
      { title: 'Biaya-Desember.pdf', note: 'Maya · 212 KB', section: 'Hari ini' },
      { title: 'Catatan-rilis-0.3.md', note: 'Aria · 6 KB', section: 'Hari ini' },
      { title: 'Riset-harga.xlsx', note: 'Luna · 88 KB', section: 'Minggu ini' },
      { title: 'Rekaman-uji-onboarding.mp4', note: 'Pico · 24 MB', section: 'Minggu ini' },
    ],
  },
  logins: {
    title: 'Login & browser',
    intro: 'Login tersimpan di komputer kamu. Bot memakainya tanpa melihat isinya.',
    items: [
      { title: 'github.com', note: 'andra-studio · MacBook Andra', logo: '/github-light.svg' },
      {
        title: 'console.hetzner.cloud',
        note: 'studio@contoh.id · MacBook Andra',
        logo: '/hetzner.svg',
      },
      { title: 'notion.so', note: 'Tersambung lewat aplikasi', logo: '/notion-light.svg' },
    ],
  },
  members: {
    title: 'Anggota',
    intro: 'Orang yang bekerja di Studio Pagi.',
    items: [
      { title: 'Andra (kamu)', note: 'Admin' },
      { title: 'Rani Putri', note: 'Editor' },
      { title: 'Bima Saka', note: 'Viewer' },
    ],
  },
  audit: {
    title: 'Audit',
    intro: 'Catatan siapa mengizinkan apa, dan dari perangkat mana.',
    items: [
      { title: 'Mengizinkan “git push”', note: 'Kamu · iPhone · 13.52', section: 'Hari ini' },
      { title: 'Membangunkan Studio Box', note: 'Rani · Mac · 10.04', section: 'Hari ini' },
      { title: 'Menolak “docker prune”', note: 'Kamu · iPhone · 21.18', section: 'Kemarin' },
    ],
  },
  notifications: {
    title: 'Notifikasi',
    intro: 'Ponsel hanya bergetar untuk hal yang kamu pilih.',
    items: [
      { title: 'Izin dan pertanyaan', note: 'Langsung, dengan tombol jawab', on: true },
      { title: 'Kabar mendesak', note: 'Langsung, juga di luar jam aktif', on: true },
      { title: 'Task selesai', note: 'Digabung tiap 30 menit', on: true },
      { title: 'Kabar biasa', note: 'Masuk ke briefing Mochi saja', on: false },
      { title: 'Isi pesan di layar kunci', note: 'Sembunyikan perintah dan nama file', on: false },
    ],
  },
} satisfies Record<string, { title: string; intro: string; items: Item[] }>
export type ListName = keyof typeof lists

export const market: Record<'Aplikasi' | 'Skill' | 'Template Bot', Item[]> = {
  Aplikasi: [
    { title: 'GitHub', note: 'PR, issue, dan review', logo: '/github-light.svg', on: true },
    { title: 'Linear', note: 'Ticket dan siklus', logo: '/linear.svg' },
    {
      title: 'Google Calendar',
      note: 'Jadwal dan undangan',
      logo: '/google-calendar.svg',
      on: true,
    },
    { title: 'Gmail', note: 'Baca surat, siapkan draf', logo: '/gmail.svg' },
    { title: 'Slack', note: 'Kanal dan pesan', logo: '/slack.svg' },
    { title: 'Notion', note: 'Halaman dan database', logo: '/notion-light.svg' },
  ],
  Skill: [
    { title: 'Catatan rilis', note: 'Mengubah PR menjadi catatan rilis', on: true },
    { title: 'Audit biaya', note: 'Mencari pemborosan di tagihan cloud' },
    { title: 'Ringkas makalah', note: 'Inti, metode, dan batasannya' },
  ],
  'Template Bot': [
    { title: 'Kapten Rilis', note: 'Menjaga rilis mingguan tetap jalan' },
    { title: 'Penjaga Biaya', note: 'Mengecek tagihan tiap sore' },
    { title: 'Teman Riset', note: 'Mencari dan merangkum sumber' },
  ],
}
