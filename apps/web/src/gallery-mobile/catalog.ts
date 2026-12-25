// The screens a reviewer can jump to, each with the interaction it proposes.
import type { Start } from './store'

export type Screen = {
  key: string
  group: string
  title: string
  why: string
  gestures: [string, string][]
  start: Start
}
const page = (name: NonNullable<Start['stack']>[number]['page'], id?: string): Start => ({
  stack: [{ page: name, id }],
})

export const screens: Screen[] = [
  {
    key: 'office',
    group: 'Inti',
    title: 'Kantor',
    why: 'Setiap komputer adalah satu ruangan. Sekali lihat, kamu tahu siapa bekerja, siapa menunggu, dan mesin mana yang tidur.',
    gestures: [
      ['Geser ruangan', 'Pindah komputer'],
      ['Ketuk Bot', 'Buka chat, atau keputusannya'],
      ['Nyalakan lampu', 'Bangunkan komputer'],
    ],
    start: {},
  },
  {
    key: 'talk',
    group: 'Inti',
    title: 'Tahan & arahkan',
    why: 'Satu gerakan jempol untuk memberi tugas: tahan, bicara, geser ke Bot, lepas. Tanpa membuka chat dulu.',
    gestures: [
      ['Tahan mikrofon', 'Mulai bicara'],
      ['Geser ke wajah', 'Pilih Bot'],
      ['Lepas', 'Kirim'],
      ['Ketuk saja', 'Tulis dengan keyboard'],
    ],
    start: { talking: true },
  },
  {
    key: 'deck',
    group: 'Inti',
    title: 'Keputusan',
    why: 'Inbox jadi tumpukan kartu yang habis dalam satu menit. Izin yang tidak bisa dibatalkan harus ditahan, bukan digeser.',
    gestures: [
      ['Geser kanan', 'Izinkan sekali'],
      ['Geser kiri', 'Tolak'],
      ['Geser atas', 'Tunda 1 jam'],
      ['Tahan', 'Untuk perintah menghapus'],
    ],
    start: { cover: 'deck' },
  },
  {
    key: 'chats',
    group: 'Percakapan',
    title: 'Daftar chat',
    why: 'Bot dan grup di satu daftar. Yang menunggu kamu terbaca langsung di barisnya.',
    gestures: [['Geser kiri', 'Arsipkan, bisa diurungkan']],
    start: { tab: 'chats' },
  },
  {
    key: 'chat',
    group: 'Percakapan',
    title: 'Chat Bot',
    why: 'Pekerjaan yang berjalan menempel di atas kolom tulis, jadi berhenti dan membelokkan selalu dekat jempol.',
    gestures: [
      ['Geser pesan ke kanan', 'Balas pesan itu'],
      ['Ketuk bar kerja', 'Lihat langkah, antrekan, belokkan'],
      ['Geser dari tepi kiri', 'Kembali'],
    ],
    start: { tab: 'chats', ...page('chat', 'mochi') },
  },
  {
    key: 'group',
    group: 'Percakapan',
    title: 'Chat grup',
    why: 'Hanya satu Bot yang menjawab. Mengetik @ menampilkan wajah di atas keyboard, bukan menu kecil.',
    gestures: [['Ketik @', 'Pilih Bot yang menjawab']],
    start: { tab: 'chats', ...page('chat', 'rilis') },
  },
  {
    key: 'bot',
    group: 'Percakapan',
    title: 'Profil Bot',
    why: 'Siapa dia, apa tanggung jawabnya, di mana ia bekerja.',
    gestures: [['Saklar', 'Jeda Routine miliknya']],
    start: { tab: 'chats', ...page('bot', 'mochi') },
  },
  {
    key: 'new-bot',
    group: 'Percakapan',
    title: 'Bot baru',
    why: 'Tiga keputusan saja: wajah, nama, tempat kerja. Sisanya diajarkan lewat chat.',
    gestures: [['Ketuk wajah', 'Kocok wajah baru']],
    start: { tab: 'chats', ...page('new-bot') },
  },
  {
    key: 'code',
    group: 'Code',
    title: 'Task kode',
    why: 'Diurutkan menurut apa yang bisa kamu lakukan dari ponsel. Yang siap dibaca paling besar.',
    gestures: [['Geser kiri', 'Tunda atau bangunkan']],
    start: { tab: 'code' },
  },
  {
    key: 'review',
    group: 'Code',
    title: 'Baca perubahan',
    why: 'Satu perubahan satu layar, dengan penjelasan biasa di atas kodenya. Komentar dikumpulkan lalu dikirim sekali.',
    gestures: [
      ['Geser ke atas', 'Perubahan berikutnya'],
      ['Ketuk baris', 'Komentari baris itu'],
      ['Oke', 'Tandai dan lanjut'],
    ],
    start: { tab: 'code', ...page('review', 't1') },
  },
  {
    key: 'terminal',
    group: 'Code',
    title: 'Terminal',
    why: 'Perintah yang sering dipakai cukup diketuk. Tombol esc, tab, ctrl ada di atas keyboard.',
    gestures: [
      ['Ketuk perintah', 'Langsung jalan'],
      ['Panah atas', 'Perintah sebelumnya'],
    ],
    start: { tab: 'code', ...page('terminal', 'mac') },
  },
  {
    key: 'remote',
    group: 'Code',
    title: 'Layar komputer',
    why: 'Layar atas mengikuti kursor dengan kaca pembesar, bagian bawah menjadi trackpad. Bot berhenti saat kamu mengambil alih.',
    gestures: [
      ['Ambil alih', 'Kursor jadi milikmu'],
      ['Geser area bawah', 'Gerakkan kursor'],
      ['Ketuk', 'Klik'],
    ],
    start: page('remote', 'mac'),
  },
  {
    key: 'today',
    group: 'Kerja',
    title: 'Hari ini',
    why: 'Routine dibaca seperti hari: di atas garis sudah terjadi, di bawahnya akan datang.',
    gestures: [['Geser kiri', 'Jeda Routine']],
    start: { tab: 'work', work: 'today' },
  },
  {
    key: 'board',
    group: 'Kerja',
    title: 'Board',
    why: 'Satu kolom satu layar. Kartu diangkat lalu ditaruh, tanpa menyeret melintasi layar kecil.',
    gestures: [
      ['Tahan kartu', 'Angkat'],
      ['Geser layar', 'Pindah kolom'],
      ['Taruh', 'Mulai kerja di kolom otomatis'],
    ],
    start: { tab: 'work', work: 'board' },
  },
  {
    key: 'goals',
    group: 'Kerja',
    title: 'Goals',
    why: 'Goal yang terhambat langsung menuju keputusan yang membukanya.',
    gestures: [['Geser kiri', 'Jeda Goal']],
    start: { tab: 'work', work: 'goals' },
  },
  {
    key: 'connect',
    group: 'Di luar aplikasi',
    title: 'Sambungkan',
    why: 'Pindai kode dari komputer. Alamat server sendiri tetap bisa diketik.',
    gestures: [['Ketuk kode', 'Simulasikan pindai']],
    start: { cover: 'connect' },
  },
  {
    key: 'lock',
    group: 'Di luar aplikasi',
    title: 'Layar kunci',
    why: 'Kebanyakan izin seharusnya selesai di sini, tanpa membuka aplikasi.',
    gestures: [
      ['Ketuk notifikasi', 'Buka atau tutup tombolnya'],
      ['Ketuk jam', 'Masuk ke aplikasi'],
    ],
    start: { cover: 'lock' },
  },
  {
    key: 'widgets',
    group: 'Di luar aplikasi',
    title: 'Widget',
    why: 'Jumlah keputusan dan tombol bicara, sebelum aplikasi dibuka.',
    gestures: [['Ketuk Bicara', 'Langsung merekam']],
    start: { cover: 'widgets' },
  },
  {
    key: 'account',
    group: 'Akun',
    title: 'Akun',
    why: 'Semua yang diatur sekali lalu jarang disentuh, dijauhkan dari tab utama.',
    gestures: [],
    start: page('account'),
  },
  {
    key: 'computers',
    group: 'Akun',
    title: 'Komputer',
    why: 'Bangunkan, lihat layar, atau buka terminal dari satu tempat.',
    gestures: [],
    start: page('computers'),
  },
  {
    key: 'market',
    group: 'Akun',
    title: 'Marketplace',
    why: 'Aplikasi, Skill, dan Template Bot dengan satu ketukan pasang.',
    gestures: [],
    start: page('market'),
  },
  {
    key: 'usage',
    group: 'Akun',
    title: 'Pemakaian',
    why: 'Sisa kuota tiap akun, dan kapan kembali penuh.',
    gestures: [],
    start: page('usage'),
  },
  {
    key: 'notifications',
    group: 'Akun',
    title: 'Notifikasi',
    why: 'Bot proaktif tetap tenang: hanya izin dan kabar mendesak yang menggetarkan ponsel.',
    gestures: [],
    start: page('list', 'notifications'),
  },
  {
    key: 'memory',
    group: 'Akun',
    title: 'Memori',
    why: 'Yang diingat Bot, bisa dilupakan dengan sekali geser.',
    gestures: [['Geser kiri', 'Hapus']],
    start: page('list', 'memory'),
  },
]
export const groups = [...new Set(screens.map((screen) => screen.group))]
