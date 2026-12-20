export const login = {
  normal: 'Menunggu izin',
  starting: 'Memulai',
  installing: 'Menginstal',
  failed: 'Kode kedaluwarsa',
  key: 'Pakai API key',
}
export const modelIssues = {
  catalog: 'Katalog belum tersedia',
  orgModel: 'Model tim dibatasi',
  personalModel: 'Model pribadi belum dipilih',
}
export const variants = {
  accounts: {
    multiple: 'Dua komputer',
    single: 'Satu komputer',
    checking: 'Memeriksa akun',
    retry: 'Gagal memuat',
    paused: 'Dijeda',
    offline: 'Offline',
    waiting: 'Menghubungkan',
  },
  login: { ...login, manage: 'Kelola API key' },
  provider: {
    choose: 'Daftar singkat',
    search: 'Daftar panjang',
    input: 'Input rahasia',
    browser: 'Lewat browser',
  },
  picker: {
    normal: 'Beberapa akun',
    pinned: 'Project terkunci',
    empty: 'Tanpa akun',
    error: 'Gagal memuat',
  },
  move: { normal: 'Komputer pribadi', shared: 'Milik anggota lain', grant: 'Akses baru' },
  project: {
    normal: 'Lintas komputer',
    same: 'Komputer yang sama',
    pending: 'Lanjutkan',
    empty: 'Tanpa Project',
    error: 'Gagal memuat checkout',
  },
  first: {
    single: 'Codex terhubung',
    normal: 'Beberapa akun',
    team: 'API key tim',
    ...modelIssues,
    empty: 'Tanpa akun',
    retry: 'Gagal memuat',
    models: 'Model gagal dimuat',
  },
  pair: {
    normal: 'Administrator',
    duplicate: 'Sudah terhubung',
    expired: 'Kode kedaluwarsa',
    restricted: 'Tanpa akses',
  },
  fallback: { normal: 'Ada alternatif', empty: 'Tanpa alternatif' },
  bound: {
    normal: 'Perlu login',
    card: 'Dari pesan gagal',
    revoked: 'Akses API dicabut',
    offline: 'Komputer offline',
  },
}

type Step = {
  screen: string
  label: string
  component: string
  hint: string
  states?: Record<string, string>
}
export function step(
  screen: string,
  label: string,
  component: string,
  hint: string,
  states?: Step['states'],
): Step {
  return { screen, label, component, hint, states }
}

export const accounts = step(
  'accounts',
  'Pilih akun',
  'AddAgentDialog · AccountChoices',
  'Pilih Codex di Cloud computer untuk memakai komputer yang sudah ada.',
  variants.accounts,
)
export const computer = step(
  'computer',
  'Pilih komputer',
  'AddAgentDialog · AddAgentChoices',
  'Pilih Use a private cloud computer untuk menyiapkan komputer pribadi di server organisasi.',
)
export const codex = step(
  'codex',
  'Masuk',
  'RuntimeLoginDialog · RuntimeLoginBody',
  'Klik Open ChatGPT untuk menyimulasikan persetujuan kode perangkat.',
  variants.login,
)
export const ready = step(
  'ready',
  'Cek pilihan',
  'Composer · RuntimeSelector',
  'Periksa akun di bawah pesan dan pilih model. Draf ini tidak akan dikirim.',
)
export const review = step(
  'review',
  'Tinjau dampak',
  'RuntimeSelector · ConfirmDialog',
  'Periksa akun, file, Task turunan, dan Routine yang terpengaruh sebelum memilih Move.',
  variants.move,
)
export const moved = step(
  'moved',
  'Cek tujuan',
  'Composer · RuntimeSelector',
  'Periksa akun tujuan pada percakapan yang sama. Pesan sebelumnya tidak dikirim ulang.',
)
export const picker = step(
  'picker',
  'Pilih tujuan',
  'RuntimeSelector · SelectorBoxMenu',
  'Buka komputer tujuan lalu pilih runtime lain untuk melihat konfirmasi.',
)
export const first = step(
  'first',
  'Pilih model',
  'CreateFirstBot · FirstChatRuntimeSelect',
  'Create & start chat langsung mengirim pesan pembuka. Pilih Set up later untuk menunda chat.',
  variants.first,
)
export const reconnect = step(
  'reconnect',
  'Masuk kembali',
  'RuntimeLoginDialog · BrowserCodeEntry',
  'Masukkan kode contoh DEMO lalu klik Connect. Try again membuka percobaan baru.',
  variants.login,
)
