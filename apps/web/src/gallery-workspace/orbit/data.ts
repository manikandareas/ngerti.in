import { bots } from '../sample'

export const orbitBots = [
  ...bots,
  {
    id: 'design',
    name: 'Design Bot',
    message: 'Aku sudah meninjau desain halaman baru.',
    minutes: 10,
  },
  {
    id: 'copy',
    name: 'Copy Bot',
    message: 'Semua email peluncuran sudah diperbarui.',
    minutes: 16,
  },
  { id: 'expense', name: 'Expense Bot', message: 'Ada tujuh struk yang belum masuk.', minutes: 33 },
]

export const shortcutLabels: Partial<Record<string, string>> = {
  chats: 'Obrolan',
  inbox: 'Inbox',
  boards: 'Board',
}

export const apps = [
  { name: 'Google Drive', logo: '/google-drive.svg' },
  { name: 'GitHub', logo: '/github-light.svg' },
  { name: 'Notion', logo: '/notion-light.svg' },
]

export const projects = [
  { id: 'web', name: 'studio-web', branch: 'main', message: 'Halaman portofolio Studio Sore' },
  { id: 'ui', name: 'studio-ui', branch: 'main', message: 'Komponen antarmuka bersama' },
]
