import { FingerprintPattern, Smartphone, Ticket } from 'lucide-react'
import { useState } from 'react'

import { useErrorShake } from '../hooks/useErrorShake'
import { useStableCallback } from '../hooks/useStableCallback'
import { t } from '../i18n'
import { CODE_LENGTH, completesCode, singleFlight } from '../lib/codeEntry'

import { CodeInput, codeInputClasses } from './CodeInput'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { toast } from './ui/toast'

/**
 * Asks for a code from the authenticator app, or a recovery code instead. A
 * full six-digit code submits by itself. `onSubmit` throws when the code is
 * refused; the field then shakes and the backend's reason shows in a toast.
 * With `onPasskey`, a passkey can answer instead (it runs in the browser).
 */
export function MfaCodeForm({
  onSubmit,
  onPasskey,
  submitLabel,
  autoFocus = true,
  layout = 'stacked',
}: {
  onSubmit: (code: string) => Promise<void>
  onPasskey?: () => Promise<void>
  submitLabel: string
  autoFocus?: boolean
  layout?: 'stacked' | 'sign-in'
}) {
  const standalone = layout === 'sign-in'
  const [recovery, setRecovery] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const { ref, shake, clear } = useErrorShake<HTMLInputElement>()

  const complete = (value: string) =>
    recovery ? value.trim().length > 0 : value.length === CODE_LENGTH

  async function submit(value: string) {
    if (busy || !complete(value)) return
    setBusy(true)
    try {
      await onSubmit(value)
    } catch (e) {
      toast.apiError(t('That code didn’t work'), e, {
        fallback: t('Check your internet connection and try again.'),
      })
      shake()
      ref.current?.select()
    } finally {
      setBusy(false)
    }
  }

  // One submit at a time: the auto-submit and an Enter or click right after it send one request.
  const submitLatest = useStableCallback(submit)
  const [submitOnce] = useState(() => singleFlight(submitLatest))

  async function answerWithPasskey() {
    if (busy || !onPasskey) return
    setBusy(true)
    try {
      await onPasskey()
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      toast.apiError(t('That passkey didn’t work'), e, {
        fallback: t('Check your internet connection and try again.'),
      })
    } finally {
      setBusy(false)
    }
  }

  function switchMode() {
    setRecovery(!recovery)
    setCode('')
    clear()
    requestAnimationFrame(() => ref.current?.focus())
  }

  const ModeIcon = recovery ? Smartphone : Ticket
  const modeLabel = recovery ? t('Authenticator') : t('Recovery code')
  const switchLabel = recovery ? t('Use your authenticator app') : t('Use a recovery code')
  const alternative = {
    variant: standalone ? 'secondary' : 'ghost',
    size: 'sm',
    className: standalone ? 'min-h-9 titlebar-no-drag' : 'self-start titlebar-no-drag',
  } as const

  const field = recovery ? (
    <Input
      ref={ref}
      value={code}
      autoFocus={autoFocus}
      onChange={(e) => {
        clear()
        setCode(e.target.value)
      }}
      placeholder="xxxx-xxxx-xxxx-xxxx"
      autoComplete="off"
      spellCheck={false}
      className={`${standalone ? 'min-h-[52px] titlebar-no-drag t-input' : codeInputClasses} text-center font-mono text-sm`}
    />
  ) : (
    <CodeInput
      value={code}
      inputRef={ref}
      autoFocus={autoFocus}
      onChange={(next) => {
        clear()
        setCode(next)
        if (completesCode(code, next)) void submitOnce(next)
      }}
    />
  )

  return (
    <form
      className="w-full flex flex-col gap-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        void submitOnce(code)
      }}
    >
      {standalone ? (
        <label className="flex flex-col gap-6 text-[14.5px] leading-relaxed text-secondary">
          {recovery
            ? t('Enter one of your saved recovery codes.')
            : t('Enter your 6-digit authenticator code.')}
          {field}
        </label>
      ) : (
        field
      )}
      <Button
        type="submit"
        size={standalone ? 'md' : 'lg'}
        disabled={!complete(code) || busy}
        className="w-full titlebar-no-drag"
      >
        {busy ? t('Verifying…') : submitLabel}
      </Button>
      {standalone && (
        <div aria-hidden className="my-1.5 flex items-center gap-3 text-xs text-tertiary">
          <span className="h-px flex-1 bg-line-control" />
          {t('or')}
          <span className="h-px flex-1 bg-line-control" />
        </div>
      )}
      <div
        className={
          standalone
            ? 'grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr))]'
            : 'contents'
        }
      >
        <Button type="button" {...alternative} disabled={standalone && busy} onClick={switchMode}>
          {standalone && <ModeIcon aria-hidden className="size-4" />}
          {standalone ? modeLabel : switchLabel}
        </Button>
        {onPasskey && (
          <Button
            type="button"
            {...alternative}
            disabled={busy}
            onClick={() => void answerWithPasskey()}
          >
            {standalone && <FingerprintPattern className="size-4" aria-hidden />}
            {standalone ? t('Passkey') : t('Use a passkey')}
          </Button>
        )}
      </div>
    </form>
  )
}
