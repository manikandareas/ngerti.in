import { CheckCircle2, Copy, ExternalLink, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { inputClasses } from './styles'

import type {
  ProviderConnection,
  ProviderConnectionLoginStatus,
} from '../../types/provider-connections'

export function ProviderSignInDialog({
  teamId,
  connection,
  onClose,
  onSignedIn,
}: {
  teamId: string
  connection: ProviderConnection
  onClose: () => void
  onSignedIn: () => void
}) {
  const [status, setStatus] = useState<ProviderConnectionLoginStatus>({ state: 'starting' })
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const attemptRef = useRef<string | undefined>(undefined)

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      try {
        const next = await api.atlasGetProviderConnectionLogin(teamId, connection.connectionId)

        if (!active) return
        setStatus(next)
        attemptRef.current = next.attemptId
        if (next.state === 'connected') {
          toast.success(t('{name} signed in', { name: connection.label }))
          onSignedIn()

          return
        }
        if (next.state === 'starting' || next.state === 'awaiting_authorization') {
          timer = setTimeout(() => void poll(), 1_500)
        }
      } catch (error) {
        if (!active) return
        setStatus({
          state: 'failed',
          error: parseAtlasError(error).message || t('Could not check sign-in status.'),
        })
      }
    }

    async function start() {
      try {
        const started = await api.atlasStartProviderConnectionLogin(teamId, connection.connectionId)

        if (!active) return
        setStatus(started)
        attemptRef.current = started.attemptId
        if (started.state === 'connected') {
          onSignedIn()

          return
        }
        timer = setTimeout(() => void poll(), 1_200)
      } catch (error) {
        if (!active) return
        setStatus({
          state: 'failed',
          error: parseAtlasError(error).message || t('Could not start provider sign-in.'),
        })
      }
    }

    void start()

    return () => {
      active = false
      if (timer) clearTimeout(timer)
    }
  }, [teamId, connection.connectionId, connection.label, onSignedIn])

  async function handleCancel() {
    if (
      attemptRef.current &&
      (status.state === 'starting' || status.state === 'awaiting_authorization')
    ) {
      await api
        .atlasCancelProviderConnectionLogin(teamId, connection.connectionId, attemptRef.current)
        .catch(() => undefined)
    }
    onClose()
  }

  async function submitCode(e: React.SyntheticEvent) {
    e.preventDefault()
    if (!attemptRef.current || !code.trim()) return
    setSubmitting(true)
    try {
      const next = await api.atlasSubmitProviderConnectionLoginCode(
        teamId,
        connection.connectionId,
        attemptRef.current,
        code.trim(),
      )

      setStatus(next)
      setCode('')
      toast.success(t('Authorization code submitted'))
    } catch (error) {
      toast.apiError(t('Could not submit code'), error)
    } finally {
      setSubmitting(false)
    }
  }

  function copyUserCode() {
    if (!status.userCode) return
    void navigator.clipboard?.writeText(status.userCode)
    toast.success(t('Code copied'))
  }

  const waiting = status.state === 'starting' || status.state === 'awaiting_authorization'
  const isPersonalSandbox = connection.backing === 'vps_user_sandbox'

  return (
    <Modal
      open
      onClose={() => void handleCancel()}
      title={t('Sign in to {name}', { name: connection.label })}
      description={
        isPersonalSandbox
          ? t(
              'Credentials are stored exclusively inside your private per-user VPS sandbox volume. Neither other org members nor the shared Org VPS Runtime can access them.',
            )
          : t('Credentials are stored exclusively inside this connection’s isolated VPS provider slot.')
      }
      width={500}
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button size="sm" variant="secondary" onClick={() => void handleCancel()}>
            {status.state === 'connected' ? t('Done') : t('Cancel')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-5">
        {status.state === 'starting' && (
          <div className="flex items-center gap-2.5 text-[13px] text-secondary">
            <Loader2 className="h-4 w-4 animate-spin text-tertiary" />
            <span>
              {isPersonalSandbox
                ? t('Waking your isolated VPS sandbox and starting sign-in relay…')
                : t('Starting sign-in relay on Org VPS Runtime…')}
            </span>
          </div>
        )}

        {status.state === 'awaiting_authorization' && (
          <div className="space-y-4">
            {status.userCode && status.verificationUri && (
              <div className="space-y-3 rounded-xl border border-line-control bg-surface-sunken p-4">
                <p className="text-[12.5px] text-secondary">
                  {t('Enter this one-time code on the provider verification page:')}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <code className="rounded-md bg-surface px-3 py-1.5 font-mono text-[16px] font-semibold tracking-wider text-main">
                    {status.userCode}
                  </code>
                  <Button size="sm" variant="secondary" onClick={copyUserCode}>
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    {t('Copy code')}
                  </Button>
                </div>
                <a
                  href={status.verificationUri}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-accent hover:underline"
                >
                  {t('Open verification page')}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}

            {status.authorizationUrl && (
              <form className="space-y-3" onSubmit={(e) => void submitCode(e)}>
                <a
                  href={status.authorizationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent hover:underline"
                >
                  {t('Open provider sign-in page')}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder={t('Paste the authorization code or callback URL')}
                    className={inputClasses}
                  />
                  <Button size="sm" disabled={submitting || !code.trim()}>
                    {submitting ? t('Sending…') : t('Submit')}
                  </Button>
                </div>
              </form>
            )}

            {waiting && (
              <p className="flex items-center gap-2 text-[12px] text-tertiary">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('Waiting for authorization to finish…')}
              </p>
            )}
          </div>
        )}

        {status.state === 'connected' && (
          <div className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/10 p-3.5 text-[13px] text-main">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            <div>
              <p className="font-medium">{t('Signed in and ready')}</p>
              {status.planLabel && (
                <p className="text-[12px] text-secondary">
                  {t('Plan: {plan}', { plan: status.planLabel })}
                </p>
              )}
            </div>
          </div>
        )}

        {status.state === 'failed' && (
          <p role="alert" className="rounded-xl border border-error/30 bg-error/10 p-3.5 text-[13px] text-error">
            {status.error ??
              (isPersonalSandbox
                ? t('Sign-in failed. Retry and check that per-user VPS sandboxes are enabled.')
                : t('Sign-in failed. Retry and check that the Org VPS Runtime is online.'))}
          </p>
        )}
      </div>
    </Modal>
  )
}
