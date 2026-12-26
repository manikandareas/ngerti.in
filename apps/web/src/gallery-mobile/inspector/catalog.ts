export const groups: Record<string, [string, string, string?][]> = {
  Beranda: [
    ['home', 'Chat utama'],
    ['drawer', 'Navigasi workspace', 'Drawer'],
    ['welcome', 'Percakapan pertama', 'Status'],
    ['new-chat', 'Percakapan baru', 'Sheet'],
    ['new-group', 'Buat grup', 'Sheet'],
    ['servers', 'Ganti server', 'Sheet'],
    ['search', 'Pencarian'],
    ['compose', 'Tugas baru', 'Sheet'],
    ['voice', 'Beri tugas lewat suara', 'Overlay'],
    ['microphone', 'Akses mikrofon', 'Status'],
    ['share', 'Bagikan ke Bot'],
    ['offline', 'Tanpa koneksi', 'Status'],
  ],
  Chat: [
    ['chats', 'Daftar chat'],
    ['mochi', 'Chat dengan Bot'],
    ['bot-status', 'Status Bot', 'Sheet'],
    ['delegation', 'Delegasi ke Bot'],
    ['group-status', 'Status grup', 'Sheet'],
    ['events', 'Aktivitas percakapan'],
    ['document', 'Pratinjau dokumen'],
    ['runtime', 'Pilih runtime', 'Sheet'],
    ['model', 'Pilih model', 'Sheet'],
    ['add', 'Lampiran & akses', 'Sheet'],
    ['hold', 'Opsi pesan', 'Sheet'],
    ['reply', 'Balas pesan'],
    ['attached', 'File terlampir'],
    ['access', 'Konfirmasi Full Access', 'Dialog'],
    ['picture', 'Gambar di chat'],
    ['viewer', 'Lihat gambar', 'Dialog'],
    ['failed', 'Pesan gagal', 'Sheet'],
    ['team', 'Chat grup'],
    ['team-add', 'Tambahkan ke grup', 'Sheet'],
    ['mention', 'Sebut anggota', 'Menu'],
    ['aria', 'Bot bekerja'],
    ['run', 'Langkah Bot', 'Sheet'],
    ['queue', 'Antrean pesan'],
    ['result', 'Hasil tugas'],
    ['chat-swipe', 'Arsipkan chat', 'Geser'],
    ['setup', 'Bot belum disiapkan', 'Status'],
    ['read-only', 'Chat hanya baca', 'Status'],
    ['loading', 'Memuat chat', 'Status'],
    ['error', 'Gagal memuat', 'Status'],
  ],
  Keputusan: [
    ['decision', 'Pertanyaan Bot'],
    ['multi', 'Pilih beberapa jawaban'],
    ['plan', 'Persetujuan rencana'],
    ['danger', 'Tahan untuk konfirmasi'],
    ['permission', 'Izin menjalankan perintah'],
    ['signin', 'Izin login'],
    ['cleared', 'Semua selesai', 'Status'],
  ],
  Bot: [
    ['new-bot', 'Buat Bot'],
    ['bot', 'Profil Bot'],
    ['more', 'Opsi Bot', 'Sheet'],
    ['rename', 'Ganti nama', 'Sheet'],
    ['instructions', 'Instruksi Bot', 'Sheet'],
    ['archive', 'Arsipkan Bot', 'Dialog'],
  ],
  Kerja: [
    ['work', 'Hari ini'],
    ['routines', 'Routine'],
    ['board', 'Board'],
    ['boards', 'Pilih board', 'Sheet'],
    ['ticket', 'Detail kartu', 'Sheet'],
    ['move', 'Pindahkan kartu', 'Menu'],
    ['goals', 'Daftar Goal'],
    ['goal-menu', 'Opsi Goal', 'Sheet'],
    ['goal-stop', 'Hentikan Goal', 'Dialog'],
    ['routine-swipe', 'Jeda Routine', 'Geser'],
  ],
  'Code & komputer': [
    ['code', 'Daftar tugas Code'],
    ['code-search', 'Cari tugas Code'],
    ['code-filter', 'Filter Code', 'Menu'],
    ['new-code', 'Tugas Code baru', 'Sheet'],
    ['code-files', 'File project'],
    ['code-comment', 'Komentar baris', 'Sheet'],
    ['code-swipe', 'Tunda tugas', 'Geser'],
    ['task', 'Chat tugas'],
    ['code-status', 'Status tugas Code', 'Sheet'],
    ['review', 'Tinjau perubahan'],
    ['ship', 'Kirim perubahan', 'Sheet'],
    ['terminal', 'Terminal'],
    ['remote', 'Layar komputer'],
    ['control', 'Ambil kendali'],
  ],
  Akun: [
    ['account', 'Profil & pengaturan'],
    ['computers', 'Komputer'],
    ['market', 'Marketplace'],
    ['skills', 'Skill'],
    ['files', 'File'],
    ['logins', 'Login & browser'],
    ['memory', 'Memori'],
    ['usage', 'Pemakaian'],
    ['members', 'Anggota'],
    ['invite', 'Undang orang', 'Sheet'],
    ['audit', 'Audit', 'Web'],
    ['notifications', 'Notifikasi'],
    ['security', 'Keamanan'],
    ['device-out', 'Keluarkan perangkat', 'Dialog'],
    ['sign-out', 'Keluar dari server', 'Dialog'],
    ['memory-swipe', 'Lupakan memori', 'Geser'],
    ['cancel-invite', 'Batalkan undangan', 'Geser'],
    ['member-remove', 'Keluarkan anggota', 'Dialog'],
    ['skill-remove', 'Hapus skill', 'Dialog'],
    ['protected', 'Login terkunci', 'Status'],
    ['remove', 'Hapus akun', 'Sheet'],
  ],
  Masuk: [
    ['scan', 'Pindai QR'],
    ['address', 'Alamat server'],
    ['email', 'Email'],
    ['password', 'Kata sandi'],
    ['code-entry', 'Kode verifikasi'],
    ['second', 'Verifikasi dua langkah'],
    ['confirm', 'Konfirmasi akun'],
    ['ready', 'Selamat datang'],
    ['locked', 'Kunci aplikasi'],
    ['signed-out', 'Sesi berakhir', 'Status'],
    ['update', 'Pembaruan wajib', 'Status'],
  ],
  Komponen: [
    ['kit', 'UI kit mobile'],
    ['kit-sheet', 'Contoh sheet', 'Sheet'],
  ],
}

export const screens = Object.entries(groups).flatMap(([group, items]) =>
  items.map(([id, label, kind]) => ({ group, id, label, kind })),
)
export const journeys = [
  {
    id: 'task',
    name: 'Berikan tugas ke Bot',
    steps: ['home', 'new-chat', 'compose', 'mochi', 'decision', 'cleared', 'result'],
  },
  {
    id: 'first',
    name: 'Masuk pertama kali',
    steps: ['scan', 'address', 'email', 'code-entry', 'ready', 'home'],
  },
  {
    id: 'group',
    name: 'Diskusi dengan tim',
    steps: ['home', 'drawer', 'team', 'team-add', 'mention'],
  },
  {
    id: 'bot',
    name: 'Siapkan Bot baru',
    steps: ['drawer', 'new-bot', 'runtime', 'bot', 'instructions', 'mochi'],
  },
  {
    id: 'review',
    name: 'Tinjau pekerjaan Code',
    steps: ['home', 'code', 'task', 'review', 'ship'],
  },
  {
    id: 'work',
    name: 'Kelola pekerjaan',
    steps: ['home', 'work', 'board', 'ticket', 'move', 'goals', 'goal-menu'],
  },
  {
    id: 'delegate',
    name: 'Ikuti delegasi Bot',
    steps: ['home', 'delegation', 'task', 'review', 'code-comment', 'ship'],
  },
  {
    id: 'develop',
    name: 'Mulai tugas Code',
    steps: ['code', 'new-code', 'runtime', 'model', 'task', 'code-files', 'terminal'],
  },
  {
    id: 'computer',
    name: 'Kendalikan komputer',
    steps: ['home', 'drawer', 'computers', 'remote', 'control'],
  },
  { id: 'member', name: 'Undang anggota', steps: ['home', 'account', 'members', 'invite'] },
]
// Show the nearest real entry point where the proposal adds a new surface.
export const counterpart: Record<string, string> = {
  welcome: 'empty',
}
const actualOnly = [{ id: 'empty', label: 'Tanpa Bot' }]
const known = new Set(screens.map((s) => s.id))

if (
  known.size !== screens.length ||
  Object.entries(counterpart).some(
    ([id, target]) =>
      !known.has(id) || (!known.has(target) && !actualOnly.some((s) => s.id === target)),
  ) ||
  journeys.some((j) => j.steps.some((id) => !known.has(id)))
)
  throw new Error('Invalid mobile gallery catalog')

export function lookup(id: string) {
  const found = screens.find((s) => s.id === id)

  if (!found) throw new Error('Unknown mobile gallery screen')

  return found
}

export function actualLabel(id: string) {
  return actualOnly.find((s) => s.id === id)?.label ?? lookup(id).label
}
