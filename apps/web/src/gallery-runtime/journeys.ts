import { firstChatJourneys, recoveryJourneys } from './firstChatJourneys'
import { setupJourneys } from './setupJourneys'
import { workJourneys } from './workJourneys'

export const journeys = [
  ...firstChatJourneys,
  ...setupJourneys,
  ...workJourneys,
  ...recoveryJourneys,
]

const instructions: Record<string, string> = {
  privateCloud: 'Komputer cloud ini pribadi. Periksa menu tindakan tanpa opsi berbagi.',
  privateMac: 'Mac ini pribadi. Periksa menu tindakan tanpa opsi berbagi.',
  managed:
    'Bandingkan dengan komputer pribadi. Pilih Share atau Manage access untuk mengatur anggota.',
  mac: 'Atur siapa yang dapat menggunakan Mac tim. Komputer ini bisa dibagikan.',
  unverified:
    'Simulasikan login browser yang tidak menghasilkan bukti akun. Coba lagi setelah pesan gagal muncul.',
  sameKey:
    'Akun Research yang dipakai sebelumnya disarankan pada komputer pribadi. Start chat tetap perlu diklik.',
  team: 'Tinjau model yang tersedia untuk Research sebelum memulai chat.',
  later: 'Bot sudah dibuat tanpa akun. Pilih Connect account untuk melanjutkan dari chat pribadi.',
  teamReady: 'Research sudah tersedia di chat pribadi. Periksa akun lalu pilih Start chat.',
  personalReady: 'Codex sudah tersambung. Periksa akun lalu pilih Start chat.',
  missing: 'Komputer asal tidak tersedia. Perhatikan bahwa akun lain tidak dipilih otomatis.',
  blockedPersonal: 'Akun pribadi perlu disambungkan lagi dari pengaturan provider.',
  noManage:
    'Pengguna ini hanya dapat memakai komputer. Periksa bahwa tombol Resume computer tidak muncul.',
  admin:
    'Sebagai pengelola akun, periksa arahan untuk menyambungkan kembali di pengaturan provider.',
  pausedOwner: 'Klik Resume computer. Periksa bahwa akun tetap sama dan chat belum dimulai.',
  checkingKey: 'Akun tersimpan sedang diperiksa. Perhatikan label pemilih selama pemeriksaan.',
  card: 'Pilih Sign in and resend untuk mencoba login dari pesan yang gagal.',
  catalog: 'Periksa instruksi pembaruan saat komputer belum dapat memuat katalog model.',
  orgModel: 'Lihat arahan untuk meminta admin mengaktifkan model yang didukung.',
  personalModel: 'Lihat arahan untuk memilih model di pengaturan akun pribadi.',
  several: 'Pilih akun atau Research milik tim sebelum mencoba Start chat.',
  checking: 'Akun masih diperiksa. Pilih kondisi lain untuk melihat hasilnya.',
  retry: 'Coba Retry loading accounts untuk menampilkan akun setelah pemeriksaan gagal.',
  offline: 'Coba Retry untuk memeriksa kembali koneksi komputer.',
  paused: 'Klik Resume computer untuk mengaktifkan kembali komputer yang dijeda.',
  waiting: 'Klik Retry untuk melihat daftar provider setelah komputer terhubung.',
  starting: 'Login sedang disiapkan. Pilih Menunggu izin untuk mencoba langkah berikutnya.',
  installing: 'Runtime sedang diinstal. Pilih Menunggu izin untuk melanjutkan simulasi.',
  failed: 'Kode sudah kedaluwarsa. Klik Try again untuk mendapatkan kode baru.',
  key: 'Coba formulir API key dengan data contoh. Jangan masukkan key asli.',
  manage: 'Periksa opsi untuk melepas API key dari runtime contoh.',
  input: 'Masukkan teks contoh untuk menyimulasikan login provider.',
  browser: 'Klik tautan contoh untuk menyimulasikan persetujuan provider.',
  pinned: 'Project membatasi daftar ke provider pada komputer yang ditetapkan.',
  models: 'Klik Retry loading models untuk memuat kembali model dari akun yang dipilih.',
  expired: 'Periksa alasan tombol koneksi tidak aktif setelah kode kedaluwarsa.',
  duplicate: 'Klik Connect runtime untuk melihat konfirmasi saat koneksi sudah ada.',
  restricted: 'Lihat arahan saat pengguna tidak memiliki hak administrator.',
  revoked: 'Lihat apa yang terjadi ketika akses ke API key tersimpan dicabut.',
  reconnect: 'Pilih Reconnect untuk masuk lagi ke akun Bot yang tersimpan.',
  pending: 'Tinjau checkout yang sudah disiapkan sebelum melanjutkan.',
  shared: 'Periksa siapa yang bisa melihat pekerjaan dan siapa yang kehilangan akses balas.',
  grant: 'Periksa anggota yang akan mendapat akses ke komputer tujuan.',
  chief: 'Pilih Create Bot untuk mengatur Bot baru dari dialog Chief of Staff.',
  edit: 'Tinjau nama, model, dan opsi penggantian key untuk koneksi Research.',
}

export function guidance({ current, state }: Route) {
  if (state === 'empty') {
    if (current.screen === 'fallback')
      return 'Periksa penjelasan ketika tidak ada runtime cadangan yang tersedia.'
    if (current.screen === 'project')
      return 'Lihat alasan Task belum bisa dipindahkan tanpa Project tujuan.'

    return 'Pilih Connect account untuk memulai setup saat belum ada akun.'
  }
  if (state === 'error' && current.screen === 'menu')
    return 'Periksa pesan gagal memuat runtime di dalam pemilih.'

  return instructions[state] ?? current.hint
}

export function navigate(id: string, index: number, state?: string) {
  parent.location.hash = link(id, index, state, parent.location.hash.startsWith('#redesign/'))
}

export function readRoute(hash: string) {
  const redesign = hash.startsWith('#redesign/')
  const [id, number, variant] = hash.slice(redesign ? '#redesign/'.length : 1).split('/')
  const journey = journeys.find((item) => item.id === id) ?? journeys[0]
  const index = journey.steps[Number(number) - 1] ? Number(number) - 1 : 0
  const current = journey.steps[index]
  const states = current.states ?? {}
  const state = Object.hasOwn(states, variant) ? variant : (Object.keys(states)[0] ?? 'normal')

  return { journey, index, current, state, redesign }
}

export type Route = ReturnType<typeof readRoute>
export const link = (id: string, index: number, state?: string, redesign = false) =>
  `#${[redesign && 'redesign', id, index + 1, state].filter(Boolean).join('/')}`

export function reset() {
  window.dispatchEvent(new Event('runtime-reset'))
}

export function openStep(journey: Route['journey'], screen: string, state?: string) {
  const index = journey.steps.findIndex((item) => item.screen === screen)

  if (index < 0) throw new Error(`Unknown step in runtime gallery: ${screen}`)
  navigate(journey.id, index, state)
}

export function componentName({ current, state }: Route) {
  if (
    current.screen === 'shareComputer' &&
    ['privateCloud', 'privateMac', 'managed'].includes(state)
  )
    return 'BoxRow'
  if (current.screen === 'registered' && state === 'list') return 'AgentList · LocalRuntimeList'
  if (current.screen === 'intro' && state.endsWith('Chat')) return 'Composer · RuntimeSelector'
  if (current.screen === 'bot' && state === 'chief') return 'ChiefSelectionDialog'

  return current.component
}
