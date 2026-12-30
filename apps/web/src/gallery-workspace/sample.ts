import type { AgentConversation } from '../api/agent-types'
import type { UserInfo } from '../types'

export const team = 'studio-sore'
export const studio = 'Studio Sore'
export const user: UserInfo = {
  id: 'nara',
  name: 'Nara Putri',
  username: 'nara',
  email: 'nara@example.invalid',
}
const now = Date.now()
const time = (minutes: number) => new Date(now - minutes * 60000).toISOString()

export const bots = [
  {
    id: 'mochi',
    name: 'Mochi',
    role: 'Asisten pribadi',
    avatar: 'pixel-v1:mochi:cat:peach:dot:idle:none:1:1',
    message: 'Dua sampul siap kamu pilih.',
    minutes: 2,
  },
  {
    id: 'pico',
    name: 'Pico',
    role: 'Analis data',
    avatar: 'pixel-v1:pico:bean:sky:tall:float:sprout:1:1',
    message: 'Aku sedang merangkum 24 respons.',
    minutes: 8,
  },
  {
    id: 'nori',
    name: 'Nori',
    role: 'Penulis konten',
    avatar: 'pixel-v1:nori:block:rose:happy:jelly:none:1:1',
    message: 'Draf buletin sudah siap dibaca.',
    minutes: 42,
  },
]
export const group = {
  id: 'studio',
  name: 'Tim kreatif',
  message: 'Nori membagikan draf terbaru.',
  minutes: 18,
}
export const tasks = [
  {
    id: 'feedback',
    title: 'Rangkum masukan pelanggan',
    message: 'Mengelompokkan 24 respons dari survei terakhir.',
    running: true,
    minutes: 4,
  },
  {
    id: 'newsletter',
    title: 'Tulis buletin edisi Januari',
    message: 'Draf pertama sudah siap untuk ditinjau.',
    running: false,
    minutes: 32,
  },
  {
    id: 'calendar',
    title: 'Susun kalender konten',
    message: '12 ide konten sudah dibagi ke dalam 4 pekan.',
    running: false,
    minutes: 95,
  },
]
export const decision = {
  id: 'cover',
  category: 'choice',
  question: 'Pakai sampul yang mana untuk buletin Januari?',
  options: ['Ilustrasi studio', 'Foto tim'],
  askedAt: time(2),
  status: 'open',
} as const
export const goal = {
  id: 'launch',
  title: 'Luncurkan buletin Januari',
  progress: '3 dari 5 tahap selesai',
  state: 'active',
  workState: 'ready',
  sessionId: 'nori',
}
export const routine = {
  id: 'digest',
  name: 'Rekap masukan pelanggan',
  targetSessionId: 'pico',
  enabled: true,
  triggerType: 'heartbeat',
  heartbeatIntervalSeconds: 3600,
  nextRunAt: time(-45),
}
export const ticket = {
  board_id: 'creative',
  card_id: 'assets',
  key: 'ST-12',
  title: 'Siapkan aset media sosial',
  run_status: 'running',
  session_id: 'studio',
}

function conversation(
  id: string,
  title: string,
  message: string,
  minutes: number,
): AgentConversation {
  return {
    sessionId: id,
    teamId: team,
    title,
    firstMessage: message,
    lastMessage: { text: message },
    messageCount: 3,
    isOwner: true,
    canManage: true,
    owner: user,
    createdAt: time(400),
    lastActiveAt: time(minutes),
  }
}

export function sampleChats(pending: boolean): AgentConversation[] {
  const activeBots = bots.map((bot) =>
    pending || bot.id !== 'mochi' ? bot : { ...bot, message: 'Sampul buletin sudah dipilih.' },
  )
  const faces = activeBots.map(({ id, name, avatar }) => ({
    id,
    name,
    agent: { avatar, isChiefOfStaff: id === 'mochi' },
  }))

  return [
    ...activeBots.map(({ id, name, message, minutes, avatar }, i) => ({
      ...conversation(id, name, message, minutes),
      avatar,
      isChiefOfStaff: i === 0,
      inputRequests: i === 0 && pending ? [{ ...decision, options: [...decision.options] }] : [],
    })),
    ...activeBots.map(({ id, name, message, minutes }, i) => ({
      ...conversation(`dm-${id}`, name, message, minutes),
      kind: 'channel' as const,
      faces: [faces[i]],
      agentSessionIds: [id],
    })),
    {
      ...conversation(group.id, group.name, group.message, group.minutes),
      kind: 'channel',
      group: true,
      faces,
      agentSessionIds: bots.map((bot) => bot.id),
    },
    ...tasks.map(({ id, title, message, minutes, running }) => ({
      ...conversation(id, title, message, minutes),
      runtimeState: running ? { state: 'active' as const, phase: 'running' as const } : undefined,
    })),
  ]
}
