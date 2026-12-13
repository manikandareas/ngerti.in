import assert from 'node:assert/strict'
import test from 'node:test'

import { createAttachmentTransferQueue } from './workspace-transfer-queue.ts'

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })

  return { promise, resolve, reject }
}

test('attachment transfers admit two groups globally and release the next one after a failure', async () => {
  const queue = createAttachmentTransferQueue()
  const signal = new AbortController().signal
  const first = deferred<string>()
  const second = deferred<string>()
  const third = deferred<string>()
  const started: string[] = []
  const a = queue.run(signal, async () => { started.push('a');

 return first.promise })
  const b = queue.run(signal, async () => { started.push('b');

 return second.promise })
  const c = queue.run(signal, async () => { started.push('c');

 return third.promise })

  await Promise.resolve()
  assert.deepEqual(started, ['a', 'b'])
  const failed = assert.rejects(a, /fixture upload failed/)

  first.reject(new Error('fixture upload failed'))
  await failed
  await Promise.resolve()
  assert.deepEqual(started, ['a', 'b', 'c'])
  second.resolve('b')
  third.resolve('c')
  assert.deepEqual(await Promise.all([b, c]), ['b', 'c'])
})

test('an account change removes a queued transfer before any of its work starts', async () => {
  const queue = createAttachmentTransferQueue(1)
  const gate = deferred<void>()
  const active = new AbortController()
  const queued = new AbortController()
  let started = false
  const first = queue.run(active.signal, () => gate.promise)
  const second = queue.run(queued.signal, async () => { started = true })
  const aborted = assert.rejects(second, { name: 'AbortError' })

  queued.abort(new DOMException('AccountChangedError', 'AbortError'))
  await aborted
  assert.equal(started, false)
  const next = queue.run(active.signal, async () => 'next')

  gate.resolve()
  await first
  assert.equal(await next, 'next')
  assert.equal(started, false)
})

test('an aborted active transfer releases its slot without admitting further work', async () => {
  const queue = createAttachmentTransferQueue(1)
  const account = new AbortController()
  const pending = queue.run(account.signal, (signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  let started = false
  const waiting = queue.run(account.signal, async () => { started = true })
  const assertions = [assert.rejects(pending, { name: 'AbortError' }), assert.rejects(waiting, { name: 'AbortError' })]

  await Promise.resolve()
  account.abort(new DOMException('AccountChangedError', 'AbortError'))
  await Promise.all(assertions)
  assert.equal(started, false)
  assert.equal(await queue.run(new AbortController().signal, async () => 'slot released'), 'slot released')
})
