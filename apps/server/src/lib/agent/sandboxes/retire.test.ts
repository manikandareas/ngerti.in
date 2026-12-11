import { describe, expect, it } from 'bun:test'

import { retireLegacyUserSandboxes } from './retire'

import type { DockerProxyClient } from './docker-client'
import type { UserSandboxStore } from './store'
import type { UserSandboxDoc } from './types'

const DAY = 24 * 60 * 60 * 1000

function fixture(docs: UserSandboxDoc[]) {
  const removed: string[] = []
  const store: UserSandboxStore = {
    listLive: async () => docs.filter((doc) => doc.status !== 'deprovisioned'),
    markRetired: async (sandboxId, at, volumeCleanup) => {
      Object.assign(docs.find((doc) => doc.sandboxId === sandboxId)!, {
        status: 'deprovisioned',
        deprovisionedAt: at,
        volumeCleanup,
      })
    },
    listDueVolumeCleanups: async (now) =>
      docs.filter(
        (doc) =>
          doc.volumeCleanup?.status === 'queued' && doc.volumeCleanup.retainUntil <= now,
      ),
    completeVolumeCleanup: async (sandboxId, at) => {
      Object.assign(docs.find((doc) => doc.sandboxId === sandboxId)!.volumeCleanup!, {
        status: 'completed',
        completedAt: at,
      })
    },
  }
  const docker = {
    removeContainer: async (name: string) => {
      removed.push(`container:${name}`)
    },
    removeVolume: async (name: string) => {
      removed.push(`volume:${name}`)
    },
  } as unknown as DockerProxyClient

  return { store, docker, removed }
}

const sandbox = (id: string): UserSandboxDoc => ({
  sandboxId: id,
  teamId: 'team-1',
  userId: `user-${id}`,
  containerName: `ngertiin-sandbox-${id}`,
  volumeName: `ngertiin-sandbox-vol-${id}`,
  status: 'running',
  updatedAt: new Date(0),
})

describe('retireLegacyUserSandboxes', () => {
  it('removes every container at once and each volume only after the retention window', async () => {
    const docs = [sandbox('a'), { ...sandbox('b'), status: 'paused' as const }]
    const { store, docker, removed } = fixture(docs)
    const start = new Date('2026-12-10T00:00:00Z')

    expect(
      await retireLegacyUserSandboxes({ store, docker, retentionDays: 7, now: () => start }),
    ).toEqual({ removedContainers: 2, removedVolumes: 0 })
    expect(removed).toEqual(['container:ngertiin-sandbox-a', 'container:ngertiin-sandbox-b'])

    const later = new Date(start.getTime() + 7 * DAY)

    expect(
      await retireLegacyUserSandboxes({ store, docker, retentionDays: 7, now: () => later }),
    ).toEqual({ removedContainers: 0, removedVolumes: 2 })
    expect(removed.slice(2)).toEqual(['volume:ngertiin-sandbox-vol-a', 'volume:ngertiin-sandbox-vol-b'])

    // Idempotent once nothing is left.
    expect(
      await retireLegacyUserSandboxes({ store, docker, retentionDays: 7, now: () => later }),
    ).toEqual({ removedContainers: 0, removedVolumes: 0 })
  })
})
