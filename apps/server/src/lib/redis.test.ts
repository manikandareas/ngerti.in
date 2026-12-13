import { EventEmitter } from 'node:events'

import { expect, test } from 'bun:test'

import { config } from '@/config'

import { changeSubscription, closeRedis, getRedis, withRedis } from './redis'

import type Redis from 'ioredis'

test.each(['ready', 'close'])(
  'subscriber waits for handshake %s and preserves order',
  async (event) => {
    const commands: string[] = []
    const client = Object.assign(new EventEmitter(), {
      status: 'connect',
      subscribe: (channel: string) => commands.push('on ' + channel),
      unsubscribe: (channel: string) => commands.push('off ' + channel),
    })
    const sub = client as unknown as Redis
    const first = changeSubscription(sub, 'subscribe', 'frames')
    const last = changeSubscription(sub, 'unsubscribe', 'frames')

    expect(commands).toEqual([])
    expect(client.listenerCount('ready')).toBe(1)
    client.status = event
    client.emit(event)
    await Promise.all([first, last])
    expect(commands).toEqual(['on frames', 'off frames'])
    expect(client.listenerCount('ready')).toBe(0)
    expect(client.listenerCount('close')).toBe(0)
  },
)

test('withRedis still fails open when the failure context cannot be read', async () => {
  const saved = { ...config.redis }

  config.redis.enabled = true
  config.redis.sentinels = ['127.0.0.1:1']
  const client = getRedis() as unknown as { commandQueue: unknown }
  const queue = client.commandQueue

  try {
    client.commandQueue = undefined
    expect(await withRedis(() => Promise.reject(new Error('boom')))).toBeNull()
    expect(
      await withRedis(() => {
        throw new Error('sync boom')
      }),
    ).toBeNull()
  } finally {
    // ioredis itself reads the queue while it disconnects.
    client.commandQueue = queue
    getRedis().disconnect()
    await closeRedis()
    Object.assign(config.redis, saved)
  }
})
