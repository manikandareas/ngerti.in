import { useEffect, useRef, useState } from 'react'

import { api } from '../api'
import { CodeInput, codeInputClasses } from '../components/CodeInput'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { toast } from '../components/ui/toast'
import { useErrorShake } from '../hooks/useErrorShake'
import { useStableCallback } from '../hooks/useStableCallback'
import { useTextSwap } from '../hooks/useTextSwap'
import { t } from '../i18n'
import { CODE_LENGTH, completesCode, singleFlight } from '../lib/codeEntry'
import { signInEmailError } from '../lib/emailDomain'
import { cssDurationMs, prefersReducedMotion } from '../lib/motion'
import { mfaChallenge } from '../lib/stepUp'

import { LoginAccounts } from './LoginAccounts'
import { LoginHeader } from './LoginHeader'
import { LoginMfaStep } from './LoginMfaStep'
import { LoginServer, ServerButton } from './LoginServer'
import { LoginSocialButtons } from './LoginSocialButtons'
import { useLoginServer } from './useLoginServer'

import type { AccountSummary, UserInfo } from '../types'

type Props = {
  onLogin: (user: UserInfo) => void
  /** Other accounts signed in on this computer, to continue as one. */
  accounts?: AccountSummary[]
  /** Why this screen is shown, e.g. an account that must sign in again. */
  notice?: string
  /** Signing in to one more account: back to the workspace without it. */
  onCancel?: () => void
  /** Opens on a later step with its email (the onboarding gallery's jump). */
  preview?: { step: 'code' | 'mfa'; email: string; mfaToken?: string }
  onChooseAccount?: (account: AccountSummary) => void
}

export function LoginView({
  onLogin,
  accounts = [],
  notice,
  onCancel,
  preview,
  onChooseAccount,
}: Props) {
  const [step, setStep] = useState<'start' | 'code' | 'mfa'>(preview?.step ?? 'start')
  const [mfaToken, setMfaToken] = useState<string | null>(preview?.mfaToken ?? null)
  const [email, setEmail] = useState(preview?.email ?? '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null)
  const { ref: emailRef, shake: shakeEmail } = useErrorShake<HTMLInputElement>()
  const {
    ref: codeRef,
    shake: shakeCode,
    clear: clearCodeError,
  } = useErrorShake<HTMLInputElement>()
  const { ref: sendLabelRef, text: sendLabelText } = useTextSwap<HTMLSpanElement>(
    busy === 'send' && step === 'start' ? t('Sending code…') : t('Continue with email'),
  )
  const { ref: verifyLabelRef, text: verifyLabelText } = useTextSwap<HTMLSpanElement>(
    busy === 'verify' ? t('Verifying…') : t('Verify code'),
  )
  const { ref: resendLabelRef, text: resendLabelText } = useTextSwap<HTMLSpanElement>(
    busy === 'send' && step === 'code' ? t('Sending…') : t('Resend code'),
  )
  const shownStep = useRef(step)
  // A different server may offer different providers.
  const [serverChanges, setServerChanges] = useState(0)
  const server = useLoginServer(() => setServerChanges((n) => n + 1))

  const editingServer = step === 'start' && server.editing

  // Both steps stay mounted, so focus the active field after the
  // slide has settled instead of relying on autoFocus at mount.
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    if (step === 'mfa') return
    const field = step === 'code' ? codeRef : emailRef
    const timer = window.setTimeout(
      () => field.current?.focus(),
      prefersReducedMotion() ? 0 : cssDurationMs('--page-slide-dur', 250),
    )

    return () => window.clearTimeout(timer)
  }, [step, codeRef, emailRef])

  async function handleSendCode() {
    if (!email.trim() || busy) return
    const emailError = signInEmailError(email.trim())

    if (emailError) {
      shakeEmail()
      toast.error(t('Invalid email'), emailError)

      return
    }
    setBusy('send')
    try {
      await api.authEmailRequestCode(email.trim())
      setCode('')
      clearCodeError()
      setStep('code')
    } catch (e) {
      toast.apiError(t('Failed to send code'), e, {
        fallback: t('Check your internet connection and try again.'),
      })
    } finally {
      setBusy(null)
    }
  }

  async function handleVerifyCode(value: string) {
    if (value.length !== CODE_LENGTH || busy) return
    setBusy('verify')
    try {
      const user = await api.authEmailVerifyCode(email.trim(), value)

      onLogin(user)
    } catch (e) {
      setBusy(null)
      if (askForMfa(e)) return
      toast.apiError(t('Sign-in failed'), e, {
        fallback: t('Check your internet connection and try again.'),
      })
      shakeCode()
      codeRef.current?.select()
    }
  }

  /** Moves on to the authenticator code when the sign-in needs one. */
  function askForMfa(e: unknown): boolean {
    const token = mfaChallenge(e)

    if (!token) return false
    setMfaToken(token)
    setStep('mfa')

    return true
  }

  // One verify at a time: the auto-submit and an Enter or click right after it send one request.
  const verifyLatest = useStableCallback(handleVerifyCode)
  const [verifyCode] = useState(() => singleFlight(verifyLatest))

  // The sixth digit (typed, pasted or autofilled) submits; Verify stays for a retry.
  function enterCode(next: string) {
    clearCodeError()
    setCode(next)
    if (completesCode(code, next)) void verifyCode(next)
  }

  return (
    <div className="titlebar-drag sidebar-surface relative flex h-full overflow-y-auto px-5 pb-8 pt-12">
      <div className="onb-login titlebar-no-drag m-auto w-full max-w-[384px]">
        {editingServer && <LoginServer server={server} />}
        <div hidden={editingServer}>
          <LoginHeader
            step={step}
            accounts={accounts}
            email={email.trim()}
            notice={notice}
            adding={Boolean(onCancel)}
          />
          {step === 'start' && <LoginAccounts accounts={accounts} onChoose={onChooseAccount} />}
          <div className="t-page-slide w-full" data-page={{ start: 1, code: 2, mfa: 3 }[step]}>
            <section className="t-page" data-page-id="1" inert={step !== 'start'}>
              {server.current !== '' && (
                <div className="onb-social">
                  <LoginSocialButtons
                    key={serverChanges}
                    onLogin={onLogin}
                    onMfaRequired={(e) => askForMfa(e)}
                  />
                </div>
              )}

              <form
                className="w-full flex flex-col gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSendCode()
                }}
              >
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-label={t('Email address')}
                  placeholder="you@example.com"
                  autoComplete="email"
                  readOnly={busy !== null}
                  ref={emailRef}
                  className={`${codeInputClasses} text-sm`}
                />
                <Button
                  type="submit"
                  disabled={!email.trim() || busy !== null}
                  className="w-full titlebar-no-drag"
                >
                  <span ref={sendLabelRef} className="t-text-swap">
                    {sendLabelText}
                  </span>
                </Button>
              </form>
              <ServerButton server={server} disabled={busy !== null} />
            </section>
            <section className="t-page" data-page-id="2" inert={step !== 'code'}>
              <form
                className="w-full flex flex-col gap-2.5"
                onSubmit={(e) => {
                  e.preventDefault()
                  void verifyCode(code)
                }}
              >
                <CodeInput value={code} inputRef={codeRef} onChange={enterCode} />
                <Button
                  type="submit"
                  disabled={code.length !== CODE_LENGTH || busy !== null}
                  className="w-full titlebar-no-drag"
                >
                  <span ref={verifyLabelRef} className="t-text-swap">
                    {verifyLabelText}
                  </span>
                </Button>
                <div className="flex flex-wrap items-center justify-between mt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => setStep('start')}
                    className="titlebar-no-drag"
                  >
                    {t('Use a different email')}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => void handleSendCode()}
                    className="titlebar-no-drag"
                  >
                    <span ref={resendLabelRef} className="t-text-swap">
                      {resendLabelText}
                    </span>
                  </Button>
                </div>
              </form>
            </section>
            <section className="t-page" data-page-id="3" inert={step !== 'mfa'}>
              {step === 'mfa' && mfaToken && (
                <LoginMfaStep
                  mfaToken={mfaToken}
                  onLogin={onLogin}
                  onBack={() => {
                    void api.authCancel()
                    setMfaToken(null)
                    setCode('')
                    setStep('start')
                  }}
                />
              )}
            </section>
          </div>
        </div>
        {onCancel && (!editingServer || !server.current) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="titlebar-no-drag absolute right-4 top-3"
          >
            {t('Cancel')}
          </Button>
        )}
      </div>
    </div>
  )
}
