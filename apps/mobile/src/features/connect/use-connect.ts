import { useEffect, useRef, useState } from 'react'

import { normalizeOrigin } from '../../api/servers'
import { haptics } from '../../kit/haptics'

import { ConnectError, connector, discard, enter, problemOf, secondStep } from './connector'
import { parsePairLink } from './pair-link'

import type { Granted, Problem, Provider, Welcome } from './connector'

export type Step =
  'scan' | 'address' | 'email' | 'password' | 'code' | 'second' | 'confirm' | 'ready'
export type Trouble = Problem | 'foreign' | 'address' | 'noCode'

const BEFORE: Partial<Record<Step, Step>> = {
  address: 'scan',
  email: 'address',
  password: 'email',
  code: 'email',
  second: 'email',
}

/** `link` is a pairing code opened from outside the app; `origin` a server to sign in to again. */
export function useConnect({ link, origin: again }: { link?: string; origin?: string }) {
  const [step, setStep] = useState<Step>(again ? 'address' : 'scan')
  const [origin, setOrigin] = useState(again ?? '')
  const [email, setEmail] = useState('')
  const [providers, setProviders] = useState<Provider[]>([])
  const [granted, setGranted] = useState<Granted | null>(null)
  const [welcome, setWelcome] = useState<Welcome | null>(null)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const mfaToken = useRef('')
  // The camera reports the same code many times a second; each is tried once.
  const tried = useRef('')
  // A session the server already made, but that its owner has not accepted yet.
  const offered = useRef<{ at: string; who: Granted } | null>(null)

  const go = (next: Step) => {
    setTrouble(null)
    setStep(next)
  }

  async function run(work: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    setTrouble(null)
    try {
      await work()
    } catch (error) {
      const token = secondStep(error)

      if (token) {
        mfaToken.current = token
        go('second')
      } else {
        haptics.warning()
        setTrouble(problemOf(error))
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function finish(at: string, who: Granted) {
    try {
      setWelcome(await enter(at, who))
    } catch (error) {
      // Signed in, but with nowhere to go: do not leave a session behind.
      if (error instanceof ConnectError) {
        await discard(at, who)
        go(offered.current ? 'scan' : 'email')
        offered.current = null
      }
      throw error
    }
    offered.current = null
    haptics.success()
    go('ready')
  }

  function scan(text: string) {
    if (running.current || tried.current === text) return
    tried.current = text
    const found = parsePairLink(text)

    if (!found) return setTrouble('foreign')
    void run(async () => {
      const server = connector(found.origin)

      await server.check()
      const who = await server.redeem(found.secret)

      offered.current = { at: found.origin, who }
      setOrigin(found.origin)
      setGranted(who)
      haptics.success()
      go('confirm')
    })
  }

  function open(address: string) {
    const at = normalizeOrigin(address, __DEV__)

    if (!at) return setTrouble('address')
    void run(async () => {
      const server = connector(at)

      await server.check()
      setProviders(await server.providers())
      setOrigin(at)
      go('email')
    })
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (link) scan(link)
    else if (again) open(again)
    // Only what the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, again])

  // Closing the page is also "not me".
  useEffect(
    () => () => {
      if (offered.current) void discard(offered.current.at, offered.current.who)
    },
    [],
  )

  return {
    step,
    origin,
    host: origin.replace(/^https?:\/\//, ''),
    email,
    setEmail,
    providers,
    granted,
    welcome,
    trouble,
    busy,
    go,
    back: BEFORE[step] && (() => go(BEFORE[step]!)),
    clear: () => setTrouble(null),
    fail: (what: Trouble) => {
      haptics.warning()
      setTrouble(what)
    },
    scan,
    /** The camera does not try a code twice by itself, so a silent server needs this. */
    rescan: () => {
      const text = tried.current

      tried.current = ''
      scan(text)
    },
    open,
    sendCode: () =>
      run(async () => {
        await connector(origin).sendCode(email.trim())
        go('code')
      }),
    enterCode: (code: string) =>
      run(async () => finish(origin, await connector(origin).enterCode(email.trim(), code))),
    password: (secret: string) =>
      run(async () => finish(origin, await connector(origin).password(email.trim(), secret))),
    second: (code: string) =>
      run(async () => finish(origin, await connector(origin).secondFactor(mfaToken.current, code))),
    social: (provider: Provider) =>
      run(async () => {
        const who = await connector(origin).social(provider)

        if (who) await finish(origin, who)
      }),
    accept: () => run(async () => finish(origin, granted!)),
    refuse: () => {
      void discard(origin, granted!)
      offered.current = null
      go('scan')
    },
  }
}

export type ConnectState = ReturnType<typeof useConnect>
