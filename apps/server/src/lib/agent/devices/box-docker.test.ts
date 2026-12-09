import { expect, test } from 'bun:test'

import { buildCloudComputerCreateBody } from '@/lib/agent/sandboxes/docker-client'

import { assertDockerCapacity, availableMemoryMb } from './box-docker'
import { IDLE_STOP_MS, sweepDockerBoxes } from './box-docker-sweep'

import type { DockerSweepDeps } from './box-docker-sweep'
import type { DockerProxyClient } from '@/lib/agent/sandboxes/docker-client'

test('a cloud computer is hardened, joins with its token, and keeps its home on one volume', () => {
  const body = buildCloudComputerCreateBody({
    containerName: 'ngertiin-computer-d1',
    volumeName: 'ngertiin-computer-d1-home',
    image: 'img@sha256:1',
    networkName: 'ngertiin-cloud-computers',
    apiUrl: 'https://app.example.com',
    joinToken: 'nbj_x',
    hostGatewayNames: ['app.example.com'],
    labels: { 'ngertiin.kind': 'cloud-computer' },
    quotas: { cpus: 1.5, memoryMb: 2048, pidsLimit: 256 },
  }) as { User: string; Env: string[]; HostConfig: Record<string, unknown> }

  expect(body.User).toBe('1000:1000')
  expect(body.Env).toEqual(['NGERTIIN_JOIN_TOKEN=nbj_x', 'NGERTIIN_API_URL=https://app.example.com'])
  expect(body.HostConfig).toMatchObject({
    Privileged: false,
    CapDrop: ['ALL'],
    SecurityOpt: ['no-new-privileges:true'],
    Binds: [],
    Memory: 2048 * 1024 * 1024,
    MemorySwap: 2048 * 1024 * 1024,
    PidsLimit: 256,
    ExtraHosts: ['app.example.com:host-gateway'],
    Mounts: [{ Type: 'volume', Source: 'ngertiin-computer-d1-home', Target: '/home/node', ReadOnly: false }],
  })
})

test('a cloud computer never joins the data or Docker control networks', () => {
  expect(() =>
    buildCloudComputerCreateBody({
      containerName: 'c',
      volumeName: 'v',
      image: 'i',
      networkName: 'ngertiin-prod_data',
      apiUrl: 'u',
      joinToken: 't',
      hostGatewayNames: [],
      labels: {},
      quotas: { cpus: 1, memoryMb: 512, pidsLimit: 64 },
    }),
  ).toThrow()
})

test('free memory is read from MemAvailable', () => {
  expect(availableMemoryMb('MemTotal: 8000000 kB\nMemAvailable:    1048576 kB\n')).toBe(1024)
  expect(availableMemoryMb('MemTotal: 1 kB\n')).toBeUndefined()
})

function client(running: string[]): DockerProxyClient {
  return {
    listContainers: async () =>
      running.map((deviceId) => ({ id: deviceId, running: true, labels: { 'ngertiin.device_id': deviceId } })),
  } as unknown as DockerProxyClient
}

test('a start is refused at the instance limit or on low memory, not for the computer itself', async () => {
  const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

  await expect(assertDockerCapacity(client(eight), undefined, 99_999)).rejects.toThrow(/its limit/u)
  // Restarting a running one does not count it twice.
  await expect(assertDockerCapacity(client(eight), 'h', 99_999)).resolves.toBeUndefined()
  await expect(assertDockerCapacity(client([]), undefined, 100)).rejects.toThrow(/low on memory/u)})

function deps(over: Partial<DockerSweepDeps>, calls: string[]): DockerSweepDeps {
  return {
    running: async () => [],
    usedAt: async () => undefined,
    busy: async () => false,
    stop: async (_userId, deviceId) => calls.push(`stop ${deviceId}`),
    dueSoon: async () => [],
    start: (_userId, deviceId) => calls.push(`start ${deviceId}`),
    ...over,
  }
}

test('an idle computer stops; a used, busy or never-joined one keeps running', async () => {
  const now = 10 * IDLE_STOP_MS
  const calls: string[] = []
  const used: Record<string, number | undefined> = {
    idle: now - IDLE_STOP_MS,
    recent: now - 60_000,
    busy: now - IDLE_STOP_MS,
    joining: undefined,
  }

  await sweepDockerBoxes(
    now,
    deps(
      {
        running: async () => Object.keys(used).map((deviceId) => ({ teamId: 't', userId: 'u', deviceId })),
        usedAt: async (_userId, deviceId) => used[deviceId],
        busy: async (_teamId, _userId, deviceId) => deviceId === 'busy',
      },
      calls,
    ),
  )
  expect(calls).toEqual(['stop idle'])
})

test('a computer a Routine runs on soon is started beforehand', async () => {
  const calls: string[] = []

  await sweepDockerBoxes(0, deps({ dueSoon: async () => [{ userId: 'u', deviceId: 'routine' }] }, calls))
  expect(calls).toEqual(['start routine'])
})
