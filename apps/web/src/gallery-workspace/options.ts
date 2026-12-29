import { WORKSPACE_SIDEBAR_WIDTH } from '../components/sidebar/state'

const actual = { name: 'Saat ini', hint: 'Komponen aplikasi yang sedang digunakan.' }

export const designs = {
  actual,
  a: { name: 'Embun', hint: 'Tiga tombol di samping judul Pintasan. Profil di bawahnya.' },
  b: { name: 'Saku', hint: 'Avatar, tombol pixel dan pengaturan dalam satu baris.' },
  c: { name: 'Teras', hint: 'Mochi mengintip dari teras kayu di bawah tombol pixel.' },
  d: { name: 'Kuncup', hint: 'Tombol bulat di antara pohon sakura. Profil di tengah taman.' },
  e: { name: 'Teduh', hint: 'Tombol pastel di atas profil. Mochi berteduh di bawah pohon.' },
  f: { name: 'Taman', hint: 'Mochi mengikuti tombol pixel yang kamu sorot.' },
  g: { name: 'Garis', hint: 'Tiga tujuan dengan nama lengkap, sejajar dengan menu utama.' },
  h: { name: 'Prisma', hint: 'Ikon berwarna dengan label singkat di atas profil.' },
  i: { name: 'Rapat', hint: 'Akun, tiga pintasan dan pengaturan dalam satu baris.' },
  j: { name: 'Orbit', hint: 'Flow dan Code di atas. Marketplace di samping profil.' },
}
const homes = {
  actual: {
    name: 'Sebelumnya',
    hint: 'Beranda lama, sebelum ruang kerja langsung membuka obrolan.',
  },
  a: { name: 'Fokus', hint: 'Jawab pertanyaan dan lanjutkan tugas dari satu daftar.' },
  b: { name: 'Ringkas', hint: 'Mulai tugas langsung dari Beranda.' },
  c: { name: 'Studio', hint: 'Pilih Bot berdasarkan perannya.' },
}

export type Design = keyof typeof designs
export type SidebarDesign = Exclude<Design, 'actual' | 'j'>
export type GardenDesign = (typeof gardens)[number]
export type MinimalDesign = (typeof minimal)[number]
export type HomeDesign = keyof typeof homes
export const gardens = ['a', 'b', 'c', 'd', 'e', 'f'] as const
export const minimal = ['g', 'h', 'i'] as const
export const choices = ['actual', ...gardens, ...minimal, 'j'] as const
export const original = ['actual', 'a', 'b', 'c'] as const
export const sidebarGroups = {
  abc: original,
  def: ['actual', 'd', 'e', 'f'],
  ghi: ['actual', ...minimal],
  orbit: ['actual', 'j'],
} as const

export function isMinimal(value: SidebarDesign): value is MinimalDesign {
  return minimal.some((item) => item === value)
}

export function homeOf(choice: Design): HomeDesign {
  if (choice === 'b' || choice === 'c' || choice === 'actual') return choice

  return 'a'
}
export function option(choice: Design, view: Section) {
  return view === 'home' ? homes[homeOf(choice)] : designs[choice]
}
export function sidebarWidth(choice: Design) {
  return choice === 'actual' ? WORKSPACE_SIDEBAR_WIDTH : 280
}
export const sections = { workspace: 'Ruang kerja', sidebar: 'Sidebar', home: 'Arsip Beranda' }
export type Section = keyof typeof sections
export const params = new URLSearchParams(location.search)
export const section = (
  Object.hasOwn(sections, params.get('view') ?? '') ? params.get('view') : 'workspace'
) as Section
export const design = choices.find((key) => key === params.get('design')) ?? 'actual'
export const ink = params.get('theme') === 'ink'
export const quiet = params.get('state') === 'clear'

export const groups = {
  menu: 'Menu bawah',
  abc: 'A – C',
  def: 'D – F',
  ghi: 'G – I · Minimal',
  orbit: 'J · Orbit',
}
export type SidebarSet = keyof typeof groups
const group = params.get('set')

export const sets = ['orbit', 'menu', 'abc', 'def', 'ghi'] as const
export const initialSet =
  sets.find((value) => value === group) ??
  (design === 'j' || design === 'actual' ? 'orbit' : 'menu')

export function frameUrl(value: Design, view: Section, theme: string, state: string) {
  return `?${new URLSearchParams({ preview: '1', design: value, theme, view, state })}`
}
