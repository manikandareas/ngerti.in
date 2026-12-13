import { expect, test } from 'bun:test'

test('Add account ends the prior workspace document only after login succeeds', async () => {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const oldLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const oldFetch = globalThis.fetch
  const notices = new Map<string, string>()
  const reloads: boolean[] = []
  const incoming: string[] = []
  let account = 'account-one'
  let oldRequest: AbortSignal | undefined
  const location = Object.assign(new URL('https://ngertiin.example.test'), {
    reload: () => reloads.push(oldRequest?.aborted ?? false),
  })
  const browser = Object.assign(new EventTarget(), {
    api: undefined as unknown as Window['api'],
    location,
  })

  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: notices })
  Object.defineProperty(globalThis, 'location', { configurable: true, value: location })
  Object.assign(notices, { setItem: notices.set.bind(notices) })
  globalThis.fetch = (async (input, init) => {
    const path = String(input)

    incoming.push(path)
    if (path === '/_workspace/auth/me') return Response.json({ id: account })
    if (path === '/_workspace/auth/email/verify-code') {
      if (JSON.parse(String(init?.body)).code === 'wrong')
        return Response.json(
          { error: { code: 'invalid_code', message: 'Invalid code' } },
          { status: 400 },
        )
      account = 'account-two'

      return Response.json({ id: account })
    }
    oldRequest = init?.signal ?? undefined

    return new Promise<Response>((_resolve, reject) => {
      oldRequest?.addEventListener('abort', () => reject(oldRequest?.reason), { once: true })
    })
  }) as typeof fetch

  try {
    await import('./workspace-client')
    const auth = await browser.api.authStatus()

    expect(auth.loggedIn && auth.user.id).toBe('account-one')
    const turn = browser.api.agentStart({ streamId: 'old-run', sessionId: 'old-task', messages: [] })

    expect(oldRequest?.aborted).toBe(false)

    await expect(browser.api.authEmailVerifyCode('next@example.test', 'wrong')).rejects.toThrow(
      'Invalid code',
    )
    expect(reloads).toEqual([])
    expect(notices.size).toBe(0)
    expect(oldRequest?.aborted).toBe(false)

    expect((await browser.api.authEmailVerifyCode('next@example.test', 'valid')).id).toBe(
      'account-two',
    )
    await turn
    expect(reloads).toEqual([true])
    const [noticeKey, nonce] = [...notices][0]!

    expect(nonce).toMatch(/^[0-9a-f-]{36}$/)
    browser.dispatchEvent(Object.assign(new Event('storage'), { key: noticeKey }))
    expect(reloads).toEqual([true, true])

    await expect(browser.api.authStatus()).rejects.toThrow('AccountChangedError')
    expect(incoming.filter((path) => path === '/_workspace/auth/me')).toHaveLength(1)
  } finally {
    browser.dispatchEvent(new Event('pagehide'))
    globalThis.fetch = oldFetch
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    if (oldStorage) Object.defineProperty(globalThis, 'localStorage', oldStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    if (oldLocation) Object.defineProperty(globalThis, 'location', oldLocation)
    else Reflect.deleteProperty(globalThis, 'location')
  }
})
