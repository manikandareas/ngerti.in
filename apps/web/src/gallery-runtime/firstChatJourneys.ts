import { Sparkles, Bot, House, Cloud, MessagesSquare, MonitorPause, KeyRound } from 'lucide-react'

import { step, accounts, codex, first, login, modelIssues } from './steps'

const group = 'Chat pertama'
const meet = step(
  'home',
  'Temui Bot',
  'HomeView · ChiefIntroduction',
  'Buka Home setelah membuat Bot tanpa memulai chat. Pilih Connect account untuk melihat pilihan komputer.',
)
const check = step(
  'homeCheck',
  'Periksa akses',
  'AddAgentDialog · useCloudAccountCheck',
  'Tunggu pemeriksaan akun sebelum memilih cara masuk. Gunakan Lanjut untuk melihat hasil contoh ini.',
)
const start = step(
  'homeReady',
  'Mulai chat',
  'HomeView · ChiefIntroduction',
  'Periksa label Research · Team API key. Chat baru dimulai setelah kamu memilih Start chat.',
  {
    normal: 'API key tim',
    sameKey: 'Akun sebelumnya',
    several: 'Beberapa akun',
    ...modelIssues,
  },
)
const result = step(
  'started',
  'Cek akun',
  'Composer · RuntimeSelector',
  'Cek pesan pembuka yang sudah terkirim dan akun di chat pribadi. Pengiriman disimulasikan.',
  { teamChat: 'Research', codexChat: 'Codex', claudeChat: 'Claude Code' },
)
const pending = {
  pausedOwner: 'Komputer dijeda',
  offline: 'Komputer offline',
  missing: 'Komputer tidak tersedia',
  reconnect: 'Perlu login',
  revoked: 'Akses tim dicabut',
  blockedPersonal: 'Akun pribadi terputus',
  ...modelIssues,
}

const personalAccounts = {
  codexChat: 'Codex',
  claudeChat: 'Claude Code',
  openCodeChat: 'OpenCode',
  piChat: 'Pi',
}
const intro = step(
  'intro',
  'Chat pribadi',
  'ChiefIntroduction · Composer',
  'Cek akun Bot di chat pribadi. Jika akun belum dipilih, sambungkan dari chat ini atau Home.',
  {
    ...personalAccounts,
    teamChat: 'Research',
    later: 'Setup ditunda',
    personalReady: 'Codex siap',
    normal: 'Beberapa akun',
    ...pending,
  },
)

export const firstChatJourneys = [
  {
    group,
    id: 'workspace',
    name: 'Workspace baru · AI tim',
    icon: Sparkles,
    steps: [
      step(
        'workspace',
        'Buat profil',
        'AgentSetupFlow · CreateFirstBot',
        'Tentukan nama Bot pertama. Pilih Connect account untuk menggunakan akses tim atau buat Bot sekarang dan sambungkan nanti.',
      ),
      step(
        'homeCloud',
        'Gunakan AI tim',
        'AddAgentDialog · AddAgentChoices',
        'Pilih Use team AI untuk menyiapkan komputer pribadi di server tim.',
      ),
      check,
      step(
        'homeReady',
        'Pilih model',
        'CreateFirstBot · ModelSelector',
        'Periksa Research dan pilih model. Create & start chat langsung mengirim pesan pembuka.',
        { normal: 'API key tim', several: 'Beberapa akun', ...modelIssues },
      ),
      {
        ...intro,
        states: {
          teamChat: 'Chat dengan Research',
          codexChat: 'Chat dengan Codex',
          claudeChat: 'Chat dengan Claude Code',
          later: 'Setup ditunda',
          teamReady: 'Research siap',
        },
      },
    ],
  },
  {
    group,
    id: 'first',
    name: 'Bot · Akun pribadi',
    icon: Bot,
    steps: [
      step(
        'firstEmpty',
        'Buat profil',
        'AgentSetupFlow · CreateFirstBot',
        'Saat membuat workspace, pilih wajah dan nama Bot. Pilih Connect account atau buat Bot tanpa akun untuk menunda chat.',
      ),
      {
        ...accounts,
        states: undefined,
        hint: 'Komputer pribadi sudah tersedia. Pilih Codex untuk masuk.',
      },
      { ...codex, states: login },
      first,
      intro,
    ],
  },
  {
    group,
    id: 'home',
    name: 'Home · AI tim',
    icon: House,
    steps: [
      meet,
      step(
        'homeCloud',
        'Gunakan AI tim',
        'AddAgentDialog · AddAgentChoices',
        'Pilih Use team AI untuk membuat komputer pribadi di server tim. Akun pribadi tidak perlu dihubungkan.',
      ),
      check,
      start,
      result,
    ],
  },
  {
    group,
    id: 'personal',
    name: 'Home · Akun pribadi',
    icon: Cloud,
    steps: [
      meet,
      step(
        'homeCloud',
        'Pilih komputer',
        'AddAgentDialog · AddAgentChoices',
        'Saat akses tim belum tersedia, pilih Use a private cloud computer.',
      ),
      check,
      {
        ...accounts,
        states: undefined,
        hint: 'Pemeriksaan selesai tanpa API key tim. Pilih Codex untuk masuk dengan akun pribadi.',
      },
      { ...codex, states: login },
      step(
        'homeReady',
        'Mulai chat',
        'HomeView · ChiefIntroduction',
        'Pastikan Codex terpilih. Klik Start chat untuk memulai chat dengan Bot.',
      ),
      { ...result, states: personalAccounts },
    ],
  },
  {
    group,
    id: 'pending',
    name: 'Lanjutkan dari Home',
    icon: MessagesSquare,
    steps: [
      step(
        'pendingBot',
        'Periksa kendala',
        'HomeView · ChiefIntroduction · PendingComputer',
        'Periksa kondisi komputer dan akun yang terikat ke Bot.',
        pending,
      ),
      step(
        'restoredBot',
        'Tinjau akun',
        'HomeView · ChiefIntroduction',
        'Komputer sudah aktif. Periksa akun Research yang tersimpan sebelum memilih Start chat.',
        { teamChat: 'Research', claudeChat: 'Claude Code' },
      ),
      result,
    ],
  },
]

const recovery = 'Pemulihan'
const recovered = step(
  'restored',
  'Cek draf',
  'Composer · RuntimeSelector',
  'Periksa kembali akun Research dan teks draf. Tidak ada pesan yang dikirim saat akses pulih.',
)

export const recoveryJourneys = [
  {
    group: recovery,
    id: 'resume',
    name: 'Komputer dijeda',
    icon: MonitorPause,
    steps: [
      step(
        'pausedChat',
        'Lanjutkan komputer',
        'AgentStatusBanner · Resume computer',
        'Ubah teks draf, lalu pilih Resume computer. Pemilik dan pengelola bisa mengaktifkan komputer.',
        { owner: 'Pemilik', manager: 'Pengelola', noManage: 'Hanya pengguna' },
      ),
      recovered,
    ],
  },
  {
    group: recovery,
    id: 'grant',
    name: 'Akses akun berubah',
    icon: KeyRound,
    steps: [
      step(
        'activeChat',
        'Tulis draf',
        'Composer · RuntimeSelector',
        'Ubah draf di chat yang memakai Research, lalu pilih Lanjut untuk menyimulasikan perubahan akses.',
      ),
      step(
        'lostAccess',
        'Periksa akses',
        'AgentStatusBanner · RuntimeSelector',
        'Saat akses dicabut, periksa petunjuk untuk anggota tim. Draf dan pilihan akun tetap terikat.',
        {
          revoked: 'Akses tim dicabut',
          admin: 'Pengelola akun',
          checkingKey: 'Memeriksa akses',
          ...modelIssues,
        },
      ),
      recovered,
    ],
  },
]
