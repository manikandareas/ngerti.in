import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { joinWaitlist } from '@/lib/waitlist'
import { joinedLetter, renderLetter } from '@/lib/waitlist-email'

import type * as dbActual from '@/lib/db'

type Entry = Record<string, unknown>
const saved = new Map<string, Entry>()

useDb({
  db: (() => ({
    collection: () => ({
      updateOne: async (
        { _id }: { _id: string },
        change: { $set?: Entry; $setOnInsert?: Entry },
      ) => {
        const existing = saved.get(_id)

        saved.set(_id, { ...(existing ?? change.$setOnInsert), ...change.$set })

        return { upsertedCount: existing ? 0 : 1 }
      },
    }),
  })) as unknown as typeof dbActual.db,
})

const originalEmail = { ...config.email }
const provider = spyOn(globalThis, 'fetch')

beforeEach(() => {
  saved.clear()
  provider.mockReset()
  provider.mockResolvedValue(Response.json({ id: 'mail-receipt' }))
  Object.assign(config.email, { resendApiKey: 'test-key', from: 'Ngertiin <noreply@example.com>' })
})
afterAll(() => {
  Object.assign(config.email, originalEmail)
  provider.mockRestore()
})

test('writes to a new address once', async () => {
  await joinWaitlist({ email: 'ana@example.com', useCase: 'Research' })
  await joinWaitlist({ email: 'ana@example.com', useCase: 'Something else' })
  await Bun.sleep(5)

  expect(provider).toHaveBeenCalledTimes(1)
  expect(JSON.parse(provider.mock.calls[0]?.[1]?.body as string)).toMatchObject({
    to: ['ana@example.com'],
    subject: "You're on the Ngertiin waitlist",
  })
  expect(saved.get('ana@example.com')).toMatchObject({
    useCase: 'Research',
    providerAcceptedAt: expect.any(Date),
    providerMessageId: 'mail-receipt',
  })
  expect(saved.get('ana@example.com')).not.toHaveProperty('verifiedAt')
  expect(saved.get('ana@example.com')).not.toHaveProperty('confirmedAt')
})

test('keeps the signup when the letter cannot be sent', async () => {
  provider.mockResolvedValue(new Response('down', { status: 500 }))
  await joinWaitlist({ email: 'ana@example.com' })
  await Bun.sleep(5)

  expect(saved.get('ana@example.com')).toBeDefined()
  expect(saved.get('ana@example.com')).not.toHaveProperty('providerAcceptedAt')
  expect(saved.get('ana@example.com')).not.toHaveProperty('providerMessageId')
})

test('escapes the address, and links the demo only when the site is known', () => {
  const options = { email: `"<b>$&"@example.com`, assets: 'https://app.test' }
  const { html, text } = renderLetter(joinedLetter(), options)

  expect(html).not.toContain('<b>')
  expect(html + text).not.toContain('Watch the demo')
  expect(renderLetter(joinedLetter('https://www.test'), options).text).toContain(
    'https://www.test/#demo',
  )
})
