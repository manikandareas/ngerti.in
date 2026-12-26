// From apps/server: bun --env-file=../../.env scripts/mobile-demo.ts
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

const origin = 'http://127.0.0.1:8345'
const email = 'studio.mobile.ngn5@example.test'
const name = 'Studio Kecil'
assert(process.env.NODE_ENV !== 'production')
for (const key of [
  'MONGODB_URI',
  'NGERTIIN_FILE_TRANSFER_S3_ENDPOINT',
  'NGERTIIN_FILE_TRANSFER_S3_PUBLIC_ENDPOINT',
]) {
  assert.equal(new URL(process.env[key]!).hostname, '127.0.0.1')
}
Object.assign(process.env, {
  NODE_ENV: 'development',
  PORT: '8345',
  NGERTIIN_BIND_HOST: '127.0.0.1',
  MONGODB_DB: 'ngertiin-mobile-demo',
  NGERTIIN_INSTANCE_MODE: 'multi_tenant',
  NGERTIIN_AUTH_BASE_URL: origin,
  NGERTIIN_DEV_HTTP_PORT: '0',
  ATLAS_REDIS_ENABLED: 'false',
  NGERTIIN_DEV_EMAIL_OTP_LOG: 'true',
})
await import('../src/index')
const { listDevEmails } = await import('@/lib/dev-inbox')
const { agentConversations, agentMessages } = await import('@/lib/agent/db/shared')
const { agentTriggers } = await import('@/lib/agent/trigger-db')
const { workspaceGoals } = await import('@/lib/agent/workspace-goals')
const { getBoardDetail, listBoards, createBoardCard } = await import('@/lib/agent/workspace-board')
const { projects } = await import('@/lib/agent/projects/project-store')
const { upsertAgentDevice } = await import('@/lib/agent/devices/store')
const { createTransfer, finalizeTransfer } = await import('@/lib/file-transfer/service')
const { users, teams } = await import('@/lib/identity/shared')

async function enroll() {
  const existing = await users().findOne({ email })
  if (existing && (await teams().findOne({ ownerID: existing._id, name }))) return
  async function post(path: string, body: object, token?: string) {
    const response = await fetch(origin + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify(body),
    })
    assert(response.ok, path + ' ' + response.status)
    return response.json()
  }
  await post('/auth/email/request-code', { email })
  const code = listDevEmails()
    .find((m) => m.to === email)
    ?.text.match(/\b\d{6}\b/)?.[0]
  assert(code)
  const result = await post('/auth/email/verify-code', { email, code })
  assert(
    result && typeof result === 'object' && 'token' in result && typeof result.token === 'string',
  )
  const { token } = result
  try {
    await post('/teams', { name }, token)
  } finally {
    await fetch(origin + '/auth/sessions/current', {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + token },
    })
  }
}
await enroll()
const user = await users().findOne({ email })
assert(user)
const team = await teams().findOne({ ownerID: user._id, name })
assert(team)
const userId = user._id.toHexString(),
  teamId = team._id.toHexString()
const scope = { userId, teamId },
  owner = { ownerId: userId, teamId }
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000)
const now = new Date()
const chief = await agentConversations().findOne({ ...scope, isChiefOfStaff: true })
assert(chief)
const lead = chief.sessionId
const home = await agentConversations().findOne({
  ...scope,
  kind: 'channel',
  agentSessionIds: [lead],
})
const chat = home?.sessionId ?? lead
const leadName = chief.title
const computer = { ownerId: userId, deviceId: 'studio-demo' }
const rootPath = '/studio/web'
await upsertAgentDevice(userId, {
  deviceId: computer.deviceId,
  label: 'Studio Mac · Demo',
  platform: 'darwin',
  allowLocalExec: false,
})
const projectId = (await projects().findOne({ ...owner, rootPath }))?._id ?? randomUUID()
await projects().updateOne(
  { _id: projectId },
  {
    $setOnInsert: {
      ...owner,
      rootPath,
      repositoryRoot: rootPath,
      computer,
      name: 'Studio Web',
      settings: {},
      revision: 1,
      createdAt: now,
      updatedAt: now,
    },
  },
  { upsert: true },
)

async function thread(
  title: string,
  fields: Partial<AgentConversation>,
  lines: string[],
  minutes: number,
  id?: string,
) {
  const existing = await agentConversations().findOne({
    ...scope,
    ...(id ? { sessionId: id } : { title }),
  })
  if (existing?.messageCount) return existing.sessionId
  const sessionId = existing?.sessionId ?? randomUUID()
  const channel = existing?.kind === 'channel' || fields.kind === 'channel'
  const lastActiveAt = ago(minutes)
  await agentConversations().updateOne(
    { ...scope, sessionId },
    {
      $setOnInsert: {
        title,
        createdAt: ago(minutes + lines.length),
        generalAccess: 'none',
        metadata: { source: 'app' },
      },
      $set: {
        ...fields,
        firstMessage: lines[0]!,
        messageCount: lines.length,
        lastActiveAt,
        transcriptUpdatedAt: lastActiveAt,
        activitySeq: 1,
      },
    },
    { upsert: true },
  )
  await agentMessages().insertMany(
    lines.map((text, index): AgentMessage => {
      const at = ago(minutes + lines.length - index - 1)
      return {
        sessionId,
        userId,
        messageId: randomUUID(),
        index,
        role: !channel && index % 2 ? 'assistant' : 'user',
        metadata: channel
          ? {
              version: 1,
              source: index % 2 ? 'agent.thread' : 'ngertiin',
              sentAt: at.toISOString(),
              sender:
                index % 2
                  ? { type: 'agent', id: lead, displayName: leadName }
                  : { type: 'user', id: userId, displayName: 'Nara' },
            }
          : undefined,
        parts: [{ type: 'text', text }],
        createdAt: at,
        updatedAt: at,
      }
    }),
  )
  return sessionId
}
const aria = await thread(
  'Aria',
  { avatar: 'aria', avatarBackground: 'sky' },
  [
    'Bagaimana penjualan minggu ini?',
    'Ada **128 pesanan** minggu ini, naik 16% dari minggu lalu. Kopi susu masih paling laris.',
  ],
  12,
)
const kiko = await thread(
  'Kiko',
  { avatar: 'kiko', avatarBackground: 'mint' },
  [
    'Cek tampilan laporan di HP.',
    'Grafik dan tabel sudah muat di layar kecil. Perubahan bisa kamu lihat di Code.',
  ],
  18,
)
await thread(
  'Tim Peluncuran',
  { kind: 'channel', group: true, agentSessionIds: [aria, kiko] },
  ['Kita mulai uji coba hari Jumat. Tolong cek laporan dan materi peluncuran.'],
  8,
)
const workspace = {
  kind: 'folder' as const,
  projectId,
  path: rootPath,
  computer,
  runtimeId: 'studio-demo',
}
await thread(
  'Perbaiki grafik penjualan',
  { parentSessionId: kiko, workspace },
  [
    'Rapikan grafik untuk layar kecil.',
    'Label tanggal sekarang lebih pendek dan total penjualan tetap terlihat.',
  ],
  7,
)
await thread(
  'Periksa ekspor CSV',
  { parentSessionId: kiko, workspace: { ...workspace, path: rootPath + '-csv', state: 'failed' } },
  [
    'Cek ekspor jika data kosong.',
    'Computer sedang offline. Pemeriksaan perlu dilanjutkan setelah tersambung.',
  ],
  21,
)
for (const [suffix, title, projectOrganization] of [
  ['labels', 'Perbarui label tanggal', { pinned: true }],
  ['filters', 'Tambahkan filter cabang', { snoozedAt: now, snoozedUntil: ago(-1440) }],
  ['totals', 'Hitung total pesanan', { settledAt: ago(30), settlementStatus: 'ready' }],
] as const) {
  await thread(
    title,
    {
      parentSessionId: kiko,
      readSeq: 1,
      workspace: { ...workspace, path: rootPath + '-' + suffix },
      projectOrganization,
    },
    [title, 'Catatan perubahan sudah disimpan.'],
    45,
  )
}
await thread(
  home?.title ?? chief.title,
  {},
  [
    'Bantu aku siapkan peluncuran Studio.',
    'Aku sudah membagi pekerjaan dengan Aria dan Kiko.\n\n- Aria memeriksa angka penjualan.\n- Kiko merapikan laporan di HP.',
    'Apa yang perlu aku cek hari ini?',
    '**Draf pengumuman sudah siap.**\n\nMulai Jumat, kamu bisa melihat pesanan dan produk terlaris langsung dari HP. Buka tab Laporan untuk mencoba.\n\nSisanya ada di papan tugas.',
  ],
  2,
  chat,
)
await agentConversations().updateOne(
  { ...scope, sessionId: lead, inputRequests: { $exists: false } },
  {
    $set: {
      inputRequests: [
        {
          id: randomUUID(),
          category: 'approval',
          question: 'Kapan pengumumannya dikirim?',
          body: '# Draf pengumuman Studio\n\nMulai Jumat, kamu bisa melihat pesanan dan produk terlaris langsung dari HP. Buka tab Laporan untuk mencoba.',
          options: ['Hari ini, pukul 16.00', 'Besok, pukul 09.00', 'Simpan sebagai draf'],
          askedAt: ago(4),
          status: 'open',
        },
      ],
    },
  },
)
await agentConversations().updateOne(
  { ...scope, sessionId: aria, inputRequests: { $exists: false } },
  {
    $set: {
      inputRequests: [
        {
          id: randomUUID(),
          category: 'approval',
          question: 'Gunakan laporan ini untuk peluncuran?',
          body: 'Ringkasan mencakup 128 pesanan dan tiga produk terlaris.',
          options: ['Setujui draf', 'Revisi dulu'],
          askedAt: ago(10),
          status: 'open',
        },
      ],
    },
  },
)
for (const [sessionId, title, progress, state] of [
  [lead, 'Siapkan peluncuran Studio', 'Draf siap. Menunggu persetujuan laporan.', 'paused'],
  [aria, 'Rekap penjualan mingguan', '128 pesanan sudah direkap.', 'completed'],
  [kiko, 'Rapikan laporan di HP', 'Grafik selesai. Ekspor CSV masih perlu diperiksa.', 'active'],
] as const) {
  await workspaceGoals().updateOne(
    { ...owner, sessionId, title },
    {
      $setOnInsert: {
        _id: randomUUID(),
        objective: title,
        progress,
        state,
        workState: 'waiting',
        generation: 1,
        revision: 1,
        sourceMessageIds: [],
        sourceTurnIds: [],
        createdAt: ago(90),
        updatedAt: now,
      },
    },
    { upsert: true },
  )
}
for (const [targetSessionId, title, minutes] of [
  [aria, 'Ringkasan penjualan', 35],
  [kiko, 'Pemeriksaan laporan', 20],
] as const) {
  await agentTriggers().updateOne(
    { ...scope, targetSessionId, name: title },
    {
      $setOnInsert: {
        triggerType: 'cron',
        cronExpression: '0 9 * * 1-5',
        timeZone: 'Asia/Makassar',
        messageTemplate: title,
        enabled: false,
        createdAt: ago(120),
        updatedAt: now,
        ...(targetSessionId === aria ? { lastRunAt: ago(minutes) } : { missedRunAt: ago(minutes) }),
      },
    },
    { upsert: true },
  )
}
const board = (await listBoards(owner)).boards.find((b) => b.is_default)!
const detail = await getBoardDetail(owner, board.id)
for (const [i, title] of [
  'Tinjau naskah pengumuman',
  'Uji ekspor CSV',
  'Periksa grafik di HP',
  'Rekap pesanan minggu ini',
].entries()) {
  if (detail.cards.some((c) => c.title === title)) continue
  await createBoardCard(owner, board.id, {
    column_id: detail.columns[Math.min(i, detail.columns.length - 1)]!.id,
    title,
    instruction: title,
    priority: i ? 'medium' : 'high',
    assignee_agent_id: null,
    reviewer_agent_id: null,
    dependency_ids: [],
    required_artifact_name: null,
  })
}
const fileScope = { teamId: team._id, userId, sessionId: aria }
const { fileTransferGroups } = await import('@/models')
const body = 'Produk,Pesanan\nKopi susu,64\nAmericano,40\nLatte,24\n'
const file = { fileName: 'penjualan.csv', contentType: 'text/csv', size: Buffer.byteLength(body) }
const ready = await fileTransferGroups().findOne({
  ...fileScope,
  direction: 'download',
  status: 'ready',
  expiresAt: { $gt: now },
})
let groupId = ready?._id.toHexString()
if (!groupId) {
  const transfer = await createTransfer(fileScope, 'download', [file])
  const url = transfer.files[0]!.uploadUrl
  assert.equal(new URL(url).hostname, '127.0.0.1')
  assert(
    (await fetch(url, { method: 'PUT', headers: { 'content-type': file.contentType }, body })).ok,
  )
  const completed = await finalizeTransfer(fileScope, transfer.groupId)
  assert.equal(completed.status, 'ready')
  groupId = completed.groupId
}
await agentMessages().updateOne(
  { sessionId: aria, userId, index: 1, role: 'assistant' },
  { $set: { 'parts.1': { type: 'transfer-download', groupId, files: [file] } } },
)
assert((await getBoardDetail(owner, board.id)).cards.length >= 4)
console.log('Mobile demo ready', origin, email)
