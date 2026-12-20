import {
  Boxes,
  Cloud,
  CloudCog,
  Laptop,
  Globe,
  Monitor,
  Plug,
  RefreshCw,
  UserRoundPlus,
} from 'lucide-react'

import { login, variants, step, accounts, computer, codex, ready, reconnect } from './steps'

export const setupJourneys = [
  {
    group: 'Akun AI',
    id: 'connect',
    name: 'Hubungkan akun',
    icon: Plug,
    steps: [accounts, codex, ready],
  },
  {
    group: 'Akun AI',
    id: 'another',
    name: 'Akun tambahan',
    icon: UserRoundPlus,
    steps: [
      {
        ...accounts,
        hint: 'Pilih Add another Claude Code account untuk memisahkan dua akun di satu komputer.',
      },
      step(
        'name',
        'Beri nama',
        'BoxAgentSetup',
        'Ubah nama akun tambahan agar mudah dikenali saat memilih runtime.',
      ),
      step(
        'second',
        'Masuk',
        'BoxAgentSetup · BrowserCodeEntry',
        'Gunakan kode contoh DEMO untuk menyelesaikan login akun kedua.',
        login,
      ),
      ready,
    ],
  },
  {
    group: 'Akun AI',
    id: 'provider',
    name: 'Provider OpenCode & Pi',
    icon: Boxes,
    steps: [
      { ...accounts, hint: 'Pilih OpenCode atau Pi. Akun pertama langsung masuk ke proses login.' },
      step(
        'provider',
        'Pilih provider',
        'BoxAgentSetup · RuntimeLoginStep',
        'Coba daftar provider atau lanjutkan dengan pilihan OpenAI.',
        variants.provider,
      ),
      step(
        'authorize',
        'Beri izin',
        'RuntimeLoginStep',
        'Klik tautan contoh untuk menyimulasikan persetujuan di browser.',
        { normal: 'Beri izin', unverified: 'Login belum terverifikasi' },
      ),
      ready,
    ],
  },
  {
    group: 'Akun AI',
    id: 'repair',
    name: 'Sambungkan kembali',
    icon: RefreshCw,
    steps: [
      step(
        'bound',
        'Cek kendala',
        'Composer · AgentStatusBanner',
        'Buka tindakan perbaikan untuk akun yang terikat ke percakapan.',
        variants.bound,
      ),
      step(
        'expired',
        'Coba lagi',
        'RuntimeLoginDialog · RuntimeLoginActions',
        'Kode sebelumnya kedaluwarsa. Pilih Try again untuk meminta kode baru.',
      ),
      reconnect,
      ready,
    ],
  },
  {
    group: 'Komputer',
    id: 'onboarding',
    name: 'Setup komputer (demo)',
    icon: Globe,
    steps: [
      step(
        'onboarding',
        'Pilih lokasi',
        'ComputerStep · ExecutionModePicker',
        'Demo ComputerStep. Pilih Add computer atau coba Full local di Desktop. Untuk workspace baru, lihat Bot pertama.',
        { web: 'Web', desktop: 'Desktop' },
      ),
      computer,
      accounts,
      codex,
      step(
        'welcome',
        'Mulai chat',
        'ComputerReady · FirstChatRuntimeSelect',
        'Pilih akun untuk chat pertama atau buka workspace tanpa memulai chat.',
      ),
    ],
  },
  {
    group: 'Komputer',
    id: 'cloud',
    name: 'Cloud pribadi',
    icon: Cloud,
    steps: [
      computer,
      step(
        'waiting',
        'Tunggu koneksi',
        'AddAgentDialog · AccountChoices',
        'Saat komputer masih disiapkan, cek statusnya dengan Retry.',
      ),
      { ...accounts, states: undefined },
      codex,
      ready,
    ],
  },
  {
    group: 'Komputer',
    id: 'desktop',
    name: 'Mac ini',
    icon: Monitor,
    steps: [
      { ...computer, hint: 'Pilih This computer pada simulasi Ngertiin Desktop.' },
      step(
        'local',
        'Aktifkan runtime',
        'RegisteredLocalRuntimes',
        'Klik Start local runtime untuk melihat provider yang terdaftar di Mac ini.',
      ),
      step(
        'registered',
        'Pilih provider',
        'LocalRuntimeList',
        'Pilih Sign in pada Codex. Setelah statusnya Ready, pilih Done.',
        { normal: 'Setup Mac', list: 'Local providers' },
      ),
      codex,
      ready,
    ],
  },
  {
    group: 'Komputer',
    id: 'join',
    name: 'Komputer sendiri',
    icon: Laptop,
    steps: [
      {
        ...computer,
        hint: 'Pilih Your own computer untuk menghubungkan laptop atau server yang kamu kelola.',
      },
      step(
        'join',
        'Tautkan',
        'JoinDialog',
        'Perintah dan token hanya contoh. Pilih Done untuk melihat komputer yang terhubung.',
      ),
      {
        ...accounts,
        states: undefined,
        hint: 'Komputer yang sudah terhubung muncul di daftar. Pilih provider untuk masuk.',
      },
    ],
  },
  {
    group: 'Komputer',
    id: 'rent',
    name: 'Komputer sewaan',
    icon: CloudCog,
    steps: [
      {
        ...computer,
        hint: 'Pada server yang mendukung sewa, pilih Rent a computer from Ngertiin.',
      },
      step(
        'rent',
        'Atur komputer',
        'BoxAgentForm · NewBoxFields',
        'Pilih kapasitas dan akses komputer contoh, lalu klik Create computer.',
      ),
      step(
        'rented',
        'Pilih runtime',
        'BoxAgentForm',
        'Setelah komputer aktif, pilih runtime yang akan digunakan untuk masuk.',
      ),
      codex,
      ready,
    ],
  },
]
