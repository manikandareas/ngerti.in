import { useState } from 'react'
import { renderSVG } from 'uqr'
import { ArrowRight02Icon, SecurityLockIcon } from '@hugeicons/core-free-icons'
import { explain, request } from './api'
import { Brand, Icon } from './ui'
import type { FormEvent } from 'react'

type Pair = { challenge: string; secret: string; expires: string }
type Mode = 'login' | 'recover' | 'confirm' | 'saved'
const titles: Record<Mode, string> = {
  login: 'Owner sign-in',
  recover: 'Recover access',
  confirm: 'Pair an authenticator',
  saved: 'Save your offline codes',
}
const labels: Record<Mode, string> = {
  login: 'Sign in',
  recover: 'Start recovery',
  confirm: 'Verify new device',
  saved: 'I saved the codes',
}
const descriptions: Record<Mode, string> = {
  login: 'Enter your private password and the six-digit code from your authenticator.',
  recover:
    'Use one offline code. This revokes every owner session and requires a new authenticator.',
  confirm:
    'Scan this code with your new authenticator within ten minutes. Enter the first code to finish recovery.',
  saved: 'Each code works once. Store them offline now. Your previous codes no longer work.',
}
function Landscape() {
  return (
    <div className="landscape" aria-hidden="true">
      <svg viewBox="0 0 620 800" preserveAspectRatio="xMidYMid slice">
        <defs>
          <pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r=".9" fill="currentColor" opacity=".24" />
          </pattern>
          <linearGradient id="sun" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="currentColor" />
            <stop offset="1" stopColor="currentColor" stopOpacity=".1" />
          </linearGradient>
        </defs>
        <rect width="620" height="800" fill="url(#dots)" />
        <circle cx="375" cy="318" r="167" fill="url(#sun)" />
        {Array.from({ length: 55 }, (_, n) => (
          <path
            key={n}
            d={
              'M-60 ' +
              (393 + n * 8) +
              ' Q96 ' +
              (227 + n * 14) +
              ' 260 ' +
              (391 + n * 7) +
              ' T700 ' +
              (323 + n * 12)
            }
            stroke="currentColor"
            fill="none"
            strokeWidth="1.4"
          />
        ))}
        {Array.from({ length: 38 }, (_, n) => (
          <path
            key={n}
            d={
              'M-60 ' +
              (715 + n * 5) +
              ' C154 ' +
              (780 - n * 6) +
              ' 371 ' +
              (280 + n * 11) +
              ' 660 ' +
              (484 + n * 10)
            }
            stroke="currentColor"
            fill="none"
            opacity=".65"
          />
        ))}
      </svg>
    </div>
  )
}
export function CodeField({ focus = false }: { focus?: boolean }) {
  return (
    <label>
      Authenticator code
      <input
        data-focus={focus || undefined}
        name="code"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        inputMode="numeric"
        maxLength={6}
        placeholder="000000"
        required
      />
    </label>
  )
}
export function SignIn({ ready, recover = false }: { ready: () => void; recover?: boolean }) {
  const [mode, setMode] = useState<Mode>(recover ? 'recover' : 'login')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pair, setPair] = useState<Pair>()
  const [codes, setCodes] = useState<string[]>([])
  function change(next: Mode) {
    setMode(next)
    setError('')
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = new FormData(e.currentTarget)
    const password = form.get('password')
    const code = form.get('code')
    setBusy(true)
    setError('')
    try {
      if (mode === 'saved') {
        setCodes([])
        change('login')
        return
      }
      if (mode === 'login') {
        await request('login', { password, code, stopOnly: form.has('stopOnly') })
        ready()
      } else if (mode === 'recover') {
        setPair(await request<Pair>('recover', { password, recovery: form.get('recovery') }))
        change('confirm')
      } else if (pair) {
        const result = await request<{ codes: string[] }>('confirm', {
          challenge: pair.challenge,
          code,
        })
        setCodes(result.codes)
        setPair(undefined)
        change('saved')
      }
    } catch (err) {
      setError(explain(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth">
      <div className="auth-side">
        <Brand />
        <form key={mode} onSubmit={submit} className="auth-form">
          <div>
            <h1>{titles[mode]}</h1>
            <p className="mt-2">{descriptions[mode]}</p>
          </div>
          {(mode === 'login' || mode === 'recover') && (
            <label>
              Owner password
              <input
                required
                name="password"
                autoComplete="current-password"
                minLength={16}
                maxLength={256}
                type="password"
              />
            </label>
          )}
          {mode === 'confirm' && pair && (
            <div className="text-center">
              <img
                className="mx-auto"
                alt="Authenticator setup QR code"
                width="174"
                height="174"
                src={
                  'data:image/svg+xml,' +
                  encodeURIComponent(
                    renderSVG(
                      'otpauth://totp/Ngertiin%20Admin:Owner?secret=' +
                        pair.secret +
                        '&issuer=Ngertiin%20Admin',
                    ),
                  )
                }
              />
              <details>
                <summary>Enter a setup key instead</summary>
                <code className="break-all">{pair.secret}</code>
              </details>
            </div>
          )}
          {mode === 'saved' && (
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              {codes.map((c) => (
                <code key={c}>{c}</code>
              ))}
            </div>
          )}
          {mode === 'recover' ? (
            <label>
              Offline recovery code
              <input
                name="recovery"
                autoComplete="off"
                required
                placeholder="xxxx-xxxx-xxxx-xxxx"
                maxLength={19}
              />
            </label>
          ) : (
            mode !== 'saved' && <CodeField />
          )}
          {mode === 'login' && (
            <label className="check">
              <input name="stopOnly" type="checkbox" />
              Emergency stop access only
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Verifying…' : labels[mode]}
            <Icon i={ArrowRight02Icon} />
          </button>
          {mode !== 'saved' && (
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() => {
                setPair(undefined)
                change(mode === 'recover' ? 'login' : 'recover')
              }}
            >
              {mode === 'recover'
                ? 'Back to sign-in'
                : mode === 'confirm'
                  ? 'Restart with another offline code'
                  : 'Lost your authenticator?'}
            </button>
          )}
        </form>
        <small className="flex gap-2 items-center">
          <Icon i={SecurityLockIcon} size={15} />
          Private access · Cloud Owner
        </small>
      </div>
      <Landscape />
    </main>
  )
}
