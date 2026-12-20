import {
  ArrowLeftRight,
  FileArchive,
  FolderGit2,
  KeyRound,
  Link2,
  MessageCircle,
  ShieldCheck,
  UserRoundPlus,
  Waypoints,
} from 'lucide-react'

import {
  modelIssues,
  variants,
  step,
  accounts,
  computer,
  codex,
  review,
  moved,
  picker,
} from './steps'

const botGroup = 'Bot & Task'

export const workJourneys = [
  {
    group: botGroup,
    id: 'bot',
    name: 'Bot baru',
    icon: UserRoundPlus,
    steps: [
      step(
        'bot',
        'Isi profil',
        'NewBotForm',
        'Isi nama lalu pilih Connect account untuk menyambungkan akun pertama.',
        { normal: 'Dari sidebar', chief: 'Chief of Staff' },
      ),
      step(
        'setup',
        'Cari runtime',
        'LocalAgentSetupCards',
        'Pilih Add computer untuk membuka setup dari dialog Bot baru.',
      ),
      computer,
      accounts,
      codex,
      step(
        'resumeBot',
        'Buat Bot',
        'NewBotForm',
        'Tinjau nama dan akun yang terhubung, lalu pilih Create.',
      ),
    ],
  },
  {
    group: botGroup,
    id: 'draft',
    name: 'Task baru',
    icon: MessageCircle,
    steps: [
      step(
        'draft',
        'Tulis tugas',
        'Composer · RuntimeSelector',
        'Klik Choose account di bawah draf untuk melihat komputer dan akun.',
        { normal: 'Pilih akun', empty: 'Belum terhubung', ...modelIssues },
      ),
      step(
        'menu',
        'Pilih akun',
        'RuntimeSelector · SelectorBoxMenu',
        'Di bagian Cloud computer, bandingkan Personal (Subscription) dengan Org Shared (API Key) pada Research.',
        variants.picker,
      ),
      step(
        'model',
        'Pilih model',
        'ModelSelector · ModelMenu',
        'Pilih model dan tingkat penalaran untuk akun yang dipilih di bawah draf.',
        { codexChat: 'Codex', claudeChat: 'Claude Code', teamChat: 'Research' },
      ),
    ],
  },
  {
    group: botGroup,
    id: 'import',
    name: 'Impor Bot',
    icon: FileArchive,
    steps: [
      step(
        'import',
        'Pilih tujuan',
        'BotImportDialog · BotImportGuide',
        'Pilih runtime tujuan lalu klik Choose ZIP and preview untuk memakai berkas contoh.',
      ),
      step(
        'bundle',
        'Tinjau impor',
        'BotImportDialog · SetupReview',
        'Tinjau tujuan dan pilih Bot yang akan diimpor. Tidak ada berkas yang diunggah.',
      ),
    ],
  },
  {
    group: 'Perpindahan',
    id: 'move',
    name: 'Pindah runtime',
    icon: ArrowLeftRight,
    steps: [picker, review, moved],
  },
  {
    group: 'Perpindahan',
    id: 'project',
    name: 'Pindah Task Project',
    icon: FolderGit2,
    steps: [
      {
        ...picker,
        hint: 'Pilih Codex di Studio Mac untuk memindahkan Task yang terikat ke Project.',
      },
      step(
        'project',
        'Pilih Project',
        'ProjectMoveDialog · RepositoryBaseRefs',
        'Pilih Project dan checkout tujuan. File lokal tetap di komputer asal.',
        variants.project,
      ),
      moved,
    ],
  },
  {
    group: 'Perpindahan',
    id: 'fallback',
    name: 'Runtime cadangan',
    icon: Waypoints,
    steps: [
      step(
        'failure',
        'Lihat kegagalan',
        'FailureRow',
        'Klik Set up fallback untuk mengatur cadangan, atau Switch runtime untuk pindah sekali.',
      ),
      step(
        'fallback',
        'Pilih cadangan',
        'FallbackSetupDialog',
        'Pilih runtime lain lalu klik Save & review move untuk meninjau perpindahan.',
        variants.fallback,
      ),
      review,
      step(
        'saved',
        'Cek pengaturan',
        'RuntimeFallbackPicker',
        'Periksa cadangan di Settings. Pilih None untuk menghapus pengaturan contoh.',
      ),
    ],
  },
  {
    group: 'Tim',
    id: 'team',
    name: 'API key tim',
    icon: KeyRound,
    steps: [
      step(
        'addKey',
        'Tambah key',
        'AddProviderDialog',
        'Pilih provider dan isi nama Research. Gunakan data contoh saja.',
        { normal: 'Tambah key', edit: 'Edit key' },
      ),
      step(
        'shareKey',
        'Atur akses',
        'ProviderShareDialog',
        'Tentukan siapa yang boleh menggunakan koneksi Research.',
      ),
      step(
        'teamKey',
        'Pilih koneksi',
        'Composer · RuntimeSelector',
        'Lihat label Team API key di bawah draf dan bandingkan dengan akun pribadi.',
      ),
    ],
  },
  {
    group: 'Tim',
    id: 'pair',
    name: 'Runtime eksternal',
    icon: Link2,
    steps: [
      step(
        'pair',
        'Pilih tim',
        'ConnectAgentDialog',
        'Periksa alamat dan tim tujuan sebelum menghubungkan runtime eksternal.',
        variants.pair,
      ),
      step(
        'paired',
        'Cek koneksi',
        'Composer · RuntimeSelector',
        'Buka pemilih untuk melihat runtime eksternal yang tersedia bagi tim.',
      ),
    ],
  },
  {
    group: 'Tim',
    id: 'access',
    name: 'Akses komputer',
    icon: ShieldCheck,
    steps: [
      step(
        'shareComputer',
        'Atur akses',
        'BoxAccessDialog',
        'Pilih anggota yang boleh memakai komputer tim ini.',
        {
          normal: 'Komputer sewaan',
          mac: 'Mac tim',
          privateCloud: 'Cloud pribadi',
          privateMac: 'Mac pribadi',
          managed: 'Komputer tim',
        },
      ),
      step(
        'shared',
        'Tinjau dampak',
        'RuntimeSelector · ConfirmDialog',
        'Lihat peringatan saat memindahkan percakapan ke komputer milik anggota lain.',
      ),
    ],
  },
]
