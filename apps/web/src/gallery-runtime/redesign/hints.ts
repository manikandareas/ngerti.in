import type { Route } from '../journeys'

const hints: Record<string, string> = {
  workspace: 'Coba ganti nama dan wajah Bot, lalu hubungkan akun atau lanjutkan nanti.',
  firstEmpty: 'Buat profil Bot sebelum memilih akun pribadi.',
  home: 'Buka pilihan akun dari halaman utama Bot.',
  homeCloud: 'Bandingkan tempat Bot bekerja dan kapan komputer perlu menyala.',
  homeCheck: 'Periksa apakah tim menyediakan akses sebelum masuk dengan akun pribadi.',
  homeReady: 'Periksa sumber biaya dan model sebelum melanjutkan.',
  first: 'Coba ubah model atau tunda pengaturan akun.',
  intro: 'Periksa akun di chat pribadi. Coba juga kondisi Setup ditunda.',
  started: 'Periksa pesan pembuka yang sudah terkirim dan akun yang dipakai.',
  pendingBot: 'Temukan cara memulihkan akun yang dipakai sebelumnya.',
  restoredBot: 'Pastikan Bot tetap memakai akun yang sama sebelum memulai chat.',
  accounts: 'Pilih akun langsung dari daftar. Lokasi komputer bisa diganti jika tersedia.',
  codex: 'Coba persetujuan dengan kode contoh atau pilih cara masuk lain.',
  ready: 'Periksa akun, komputer, dan model yang aktif di chat.',
  name: 'Beri nama yang membedakan kedua akun pada komputer ini.',
  second: 'Coba masukkan kode contoh untuk akun kedua.',
  provider: 'Pilih penyedia model untuk akun ini.',
  authorize: 'Bandingkan hasil login yang terverifikasi dan yang perlu diulang.',
  bound: 'Perbaiki koneksi tanpa kehilangan draf.',
  expired: 'Minta kode baru untuk akun yang sama.',
  reconnect: 'Sambungkan akun yang terputus menggunakan kode contoh.',
  onboarding: 'Bandingkan opsi web dan aplikasi desktop.',
  computer: 'Pilih komputer berdasarkan tempat Bot bekerja.',
  welcome: 'Pilih akun atau buka workspace tanpa memulai chat.',
  waiting: 'Periksa kesiapan komputer sebelum masuk.',
  local: 'Aktifkan layanan lokal di Mac agar akun bisa digunakan.',
  registered: 'Periksa akun yang siap dan yang masih perlu dihubungkan.',
  join: 'Coba salin instruksi contoh untuk menautkan komputer lain.',
  rent: 'Lihat pengaruh ukuran komputer terhadap kapasitas tim.',
  rented: 'Pilih akun di komputer yang baru disiapkan.',
  bot: 'Tentukan identitas Bot sebelum mengatur akun.',
  setup: 'Lanjutkan pengaturan komputer tanpa mengulang profil.',
  resumeBot: 'Tinjau kembali profil dan akun yang terhubung.',
  draft: 'Ketik sendiri atau pilih contoh, lalu klik Pilih akun.',
  menu: 'Bandingkan sumber biaya pribadi dan tim sebelum memilih.',
  model: 'Sesuaikan model dan tingkat penalaran untuk draf ini.',
  import: 'Pilih akun tujuan untuk melihat isi berkas contoh.',
  bundle: 'Periksa data dan jadwal yang akan diimpor.',
  picker: 'Pilih tujuan baru untuk pekerjaan yang sedang berjalan.',
  review: 'Periksa dampak perpindahan terhadap file dan anggota tim.',
  moved: 'Cek tujuan baru tanpa mengirim ulang pesan.',
  project: 'Pilih Project dan lokasi kerja untuk Task.',
  failure: 'Coba pindah sekali atau simpan akun cadangan.',
  fallback: 'Pilih cadangan untuk tim dan periksa dampaknya sebelum pindah.',
  saved: 'Coba ubah atau hapus cadangan yang disimpan.',
  addKey: 'Gunakan data contoh untuk mengatur koneksi dan model.',
  shareKey: 'Uji siapa yang diizinkan memakai akun ini.',
  teamKey: 'Periksa label biaya tim di bawah draf.',
  pair: 'Verifikasi alamat runtime dan tim penerima.',
  paired: 'Periksa nama runtime eksternal di chat.',
  shareComputer: 'Bandingkan izin pada komputer pribadi dan komputer tim.',
  shared: 'Tinjau visibilitas percakapan saat memakai komputer anggota lain.',
  pausedChat: 'Ubah draf lalu bandingkan tindakan yang tersedia untuk setiap peran.',
  activeChat: 'Edit draf lalu pilih Lanjut untuk menyimulasikan pencabutan akses.',
  lostAccess: 'Periksa tindakan yang tersedia saat akun tidak bisa digunakan.',
  restored: 'Pastikan draf dan akun tetap sama setelah akses pulih.',
}

function showsFirstMessage(screen: string, id: string, state: string) {
  if (screen === 'first') return ['single', 'normal', 'team'].includes(state)

  return screen === 'homeReady' && id === 'workspace' && ['normal', 'several'].includes(state)
}

export function designHint({ current, journey, state }: Route) {
  if (current.screen === 'registered' && state === 'list')
    return 'Tutup daftar penyedia lokal untuk kembali ke akun di Settings.'
  if (current.screen === 'draft' && state === 'empty')
    return 'Hubungkan akun untuk menjalankan tugas ini. Drafmu tetap tersimpan.'
  if (showsFirstMessage(current.screen, journey.id, state))
    return 'Buat & mulai chat langsung mengirim pesan pembuka. Atur nanti hanya menyimpan profil.'
  if (current.screen === 'intro' && state.endsWith('Chat'))
    return 'Pesan pertama sudah terkirim. Kolom pesan siap untuk balasanmu.'
  if (state === 'later') return 'Hubungkan akun dari chat pribadi setelah membuat Bot tanpa akun.'
  if (current.screen === 'accounts' && journey.id === 'another')
    return 'Tambahkan akun Claude Code kedua di komputer yang sama.'
  if (current.screen === 'accounts' && journey.id === 'provider')
    return 'Pilih OpenCode atau Pi untuk menghubungkan penyedia model.'

  return hints[current.screen] ?? current.label
}
