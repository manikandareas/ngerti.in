import { Monitor } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { SkeletonReveal } from '../../components/SkeletonReveal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { SettingsCard, SettingsGroup, SettingsRow } from './shared'
import {
  sessionDevice,
  sessionLocation,
  sessionPlace,
  sortSessions,
} from './signInSessionsPresentation'

import type { SignInSession } from '../../types'

type Load =
  | { state: 'loading' }
  | { state: 'ready'; sessions: SignInSession[] }
  // A sign-in from before sessions: it works, but has no session to manage from.
  | { state: 'signInAgain' }
  // A backend from before sessions has no such route.
  | { state: 'unavailable' }
  | { state: 'failed' }

export function SignedInDevicesSection({ onSignOut }: { onSignOut: () => void }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [busy, setBusy] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<SignInSession | 'others' | null>(null)

  const refresh = useCallback(() => {
    void api
      .atlasListSignInSessions()
      .then((sessions) => setLoad({ state: 'ready', sessions: sortSessions(sessions) }))
      .catch((err: unknown) => {
        const { code } = parseAtlasError(err)

        if (code === 'session_required') return setLoad({ state: 'signInAgain' })
        if (code === 'route_not_found') return setLoad({ state: 'unavailable' })
        setLoad({ state: 'failed' })
        toast.apiError(t('Could not load your signed-in devices'), err)
      })
  }, [])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  async function signOut(target: SignInSession | 'others') {
    setBusy(target === 'others' ? 'others' : target.id)
    try {
      if (target === 'others') {
        const revoked = await api.atlasSignOutOtherSessions()

        toast.success(
          revoked === 1
            ? t('Signed out 1 other device')
            : t('Signed out {n} other devices', { n: revoked }),
        )
      } else {
        await api.atlasSignOutSession(target.id)
        toast.success(t('Signed out {device}', { device: sessionDevice(target) }))
      }
    } catch (err) {
      toast.apiError(t('Could not sign out'), err)
    } finally {
      setBusy(null)
      refresh()
    }
  }

  const sessions = load.state === 'ready' ? load.sessions : []
  const others = sessions.filter((s) => !s.current)

  return (
    <SettingsGroup
      title={t('Signed-in devices')}
      description={t(
        'Where your account is signed in. Sign out anything you don’t recognize, then change your password.',
      )}
      actions={
        others.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy !== null}
            onClick={() => setConfirming('others')}
          >
            {t('Sign out all other devices')}
          </Button>
        )
      }
      bare
    >
      {load.state === 'signInAgain' && (
        <SettingsCard>
          <SettingsRow
            label={t('Sign in again to manage your devices.')}
            description={t('This device signed in before device management existed.')}
          >
            <Button type="button" size="sm" onClick={onSignOut}>
              {t('Sign out and sign in again')}
            </Button>
          </SettingsRow>
        </SettingsCard>
      )}
      {load.state === 'unavailable' && (
        <SettingsCard>
          <SettingsRow label={t('Device management isn’t available on this server yet.')} disabled />
        </SettingsCard>
      )}
      {load.state === 'failed' && (
        <SettingsCard>
          <SettingsRow label={t('Couldn’t load your signed-in devices.')}>
            <Button type="button" size="sm" variant="secondary" onClick={refresh}>
              {t('Retry')}
            </Button>
          </SettingsRow>
        </SettingsCard>
      )}
      {(load.state === 'loading' || load.state === 'ready') && (
        <SkeletonReveal
          ready={load.state === 'ready'}
          skeleton={<div aria-busy="true" className="h-[116px] rounded-[10px] bg-state-selected" />}
        >
          <SettingsCard>
            {sessions.map((session) => (
              <SettingsRow
                key={session.id}
                icon={<Monitor className="h-3.5 w-3.5" strokeWidth={1.8} />}
                label={
                  <span className="flex items-center gap-2">
                    <span className="truncate">{sessionDevice(session)}</span>
                    {session.current && (
                      <span className="shrink-0 rounded bg-state-selected px-1.5 py-0.5 text-[11px] font-normal text-secondary">
                        {t('This device')}
                      </span>
                    )}
                  </span>
                }
                description={
                  // Device · location · last active. The IP is on hover, where a
                  // long IPv6 cannot push the time out of the row.
                  <span className="flex items-center gap-1.5">
                    {session.current && (
                      <span className="size-1.5 shrink-0 rounded-full bg-status-success" />
                    )}
                    <Tooltip
                      content={sessionPlace(session)}
                      triggerClassName="min-w-0"
                      disabled={!session.ip}
                    >
                      <span className="min-w-0 truncate">{sessionLocation(session)}</span>
                    </Tooltip>
                    <span className="shrink-0">
                      ·{' '}
                      {session.current
                        ? t('Active now')
                        : t('Last active {when}', {
                            when: relativeTimeFromNow(session.lastUsedAt),
                          })}
                    </span>
                  </span>
                }
              >
                {!session.current && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => setConfirming(session)}
                  >
                    {t('Sign out')}
                  </Button>
                )}
              </SettingsRow>
            ))}
          </SettingsCard>
        </SkeletonReveal>
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={
          confirming === 'others'
            ? t('Sign out all other devices')
            : t('Sign out {device}', { device: confirming ? sessionDevice(confirming) : '' })
        }
        description={
          confirming === 'others'
            ? t('Every device except this one will need to sign in again.')
            : t('That device will need to sign in again.')
        }
        confirmLabel={t('Sign out')}
        destructive
        onConfirm={() => (confirming ? signOut(confirming) : undefined)}
        onClose={() => setConfirming(null)}
      />
    </SettingsGroup>
  )
}
