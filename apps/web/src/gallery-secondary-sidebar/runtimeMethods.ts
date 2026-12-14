import type { RuntimeInstance } from '../types/runtime'

import { iso, member, teammates, TEAM_INFO } from './sampleTeam.ts'
import { ok } from './sampleApi.ts'
import type { FixtureMethods } from './sampleApi.ts'

const runtimes: RuntimeInstance[] = [
  {
    id: 'rt-codex',
    provider: 'codex',
    label: 'Codex · Studio',
    kind: 'managed',
    status: 'active',
    createdAt: iso(50000),
    image: 'ngertiin/codex:latest',
  },
  {
    id: 'rt-claude',
    provider: 'claude-code',
    label: 'Claude Code',
    kind: 'external',
    status: 'active',
    createdAt: iso(50000),
  },
  {
    id: 'rt-pi',
    provider: 'pi',
    label: 'Pi · Research',
    kind: 'managed',
    status: 'disabled',
    createdAt: iso(50000),
  },
]
const quotas = runtimes.map((r, i) => ({
  runtimeId: r.id,
  provider: r.provider,
  fetchedAt: iso(),
  available: true,
  plan: 'Pro',
  windows: [
    { id: 'five-hour', label: '5-hour', usedPercent: 26 + 20 * i, resetsAt: iso(-90) },
    { id: 'weekly', label: 'Weekly', usedPercent: 62, resetsAt: iso(-3000) },
  ],
}))
const fallbacks: Record<string, string | null> = {}

export const runtimeMethods: FixtureMethods = {
  fileTransferListDownloads: async () => ({
    groups: [
      {
        groupId: 'demo-downloads',
        direction: 'download',
        status: 'ready',
        label: 'Release report',
        createdAt: iso(5),
        expiresAt: iso(-1440),
        files: ['release-report.md', 'readiness.csv', 'preview.png'].map((fileName, i) => ({
          id: `file-${i}`,
          fileName,
          relPath: fileName,
          size: 4096,
          contentType: i === 2 ? 'image/png' : 'text/plain',
          status: 'ready',
        })),
      },
    ],
  }),
  fileTransferDownloadOne: async ({ fileName }) => {
    const url = URL.createObjectURL(new Blob(['Gallery sample output'], { type: 'text/plain' }))
    const a = document.createElement('a')

    a.href = url
    a.download = fileName
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)

    return { saved: true }
  },
  atlasListTeamMembers: async () => [member, ...teammates],
  atlasListTeams: async () => [TEAM_INFO],
  atlasListRuntimeInstances: async () => runtimes,
  atlasListRuntimeQuotas: async () => quotas,
  atlasGetRuntimeInstanceStatus: async () => ({
    configured: true,
    selected: true,
    online: true,
    authenticated: true,
    connected: true,
    runtimeVersion: '0.130.8',
    latencyMs: 24,
    uptimeSeconds: 18000,
    attachedConversations: 9,
    busyConversations: 2,
    runtimeUpdate: {
      state: 'available',
      currentVersion: '0.130.8',
      latestVersion: '0.131.0',
      releaseUrl: '',
    },
  }),
  atlasGetRuntimeInstanceMetrics: async () => ({
    samples: Array.from({ length: 24 }, (_, i) => ({
      at: iso(24 - i),
      cpuMillicores: 180 + ((i * 23) % 250),
      memoryBytes: 1.4e9 + i * 1e7,
      sessions: 6 + (i % 3),
      diskTotalBytes: 50e9,
      diskUsedBytes: 14e9,
    })),
  }),
  atlasGetRuntimeQuotaHistory: async () =>
    quotas.flatMap((q) =>
      q.windows.map((w) => ({
        runtimeId: q.runtimeId,
        windowId: w.id,
        label: w.label,
        points: Array.from({ length: 14 }, (_, i) => ({
          at: iso((14 - i) * 60),
          usedPercent: (i * 7) % 90,
        })),
      })),
    ),
  atlasGetRuntimeFallback: async () => ({ fallbacks }),
  atlasUpdateRuntimeInstance: async (_team, id, patch) => {
    Object.assign(
      runtimes.find((r) => r.id === id)!,
      patch,
    )

    return ok()
  },
  atlasPutRuntimeFallback: async (_team, id, fallback) => {
    fallbacks[id] = fallback

    return { fallbacks }
  },
  atlasRequestRuntimeUpdate: async () => ({ version: '0.131.0' }),
  boxListDevices: async () => ({ devices: [], enabled: false }),
  atlasQueryTeamUsage: async (_team, query) => ({
    rows: [
      {
        keys: {
          [query.groupBy ?? 'model']: 'gpt-5',
          ...(query.bucket ? { time: iso(1440) } : {}),
        },
        inputTokens: 240000,
        cachedInputTokens: 64000,
        cacheWriteTokens: 0,
        outputTokens: 50000,
        reasoningTokens: 10000,
        totalTokens: 290000,
        costUsd: 1.24,
      },
    ],
    names: {},
  }),
}
