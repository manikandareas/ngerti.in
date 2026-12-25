import { Check, Smartphone } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { QrCode } from '../../components/QrCode'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { SettingsCard, SettingsGroup, SettingsRow } from './shared'

import type { Pairing } from '../../types'

const POLL_MS = 2_000
/** A code lasts two minutes. After this many the panel waits for a click, not all night. */
const MAX_CODES = 5

type View =
  | { state: 'idle' | 'starting' | 'unavailable' | 'paused' }
  | { state: 'code'; pairing: Pairing; count: number }
  | { state: 'connected'; device: string }

function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))

  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`
}

/** Shows a code that signs a phone in to this account on this server. */
export function PairPhone({ onConnected }: { onConnected: () => void }) {
  const [view, setView] = useState<View>({ state: 'idle' })
  const [now, setNow] = useState(() => Date.now())

  const show = useCallback(async (count: number) => {
    if (count === 1) setView({ state: 'starting' })
    try {
      setView({ state: 'code', pairing: await api.atlasCreatePairing(), count })
      setNow(Date.now())
    } catch (err) {
      const { code } = parseAtlasError(err)

      // No Redis on this server, or a server from before phones.
      if (code === 'pairing_unavailable' || code === 'route_not_found')
        return setView({ state: 'unavailable' })
      setView({ state: count === 1 ? 'idle' : 'paused' })
      toast.apiError(t('Could not make a code'), err)
    }
  }, [])

  const pairing = view.state === 'code' ? view.pairing : null
  const count = view.state === 'code' ? view.count : 0

  useEffect(() => {
    if (!pairing) return
    let asking = false
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (asking || document.hidden) return
      asking = true
      void api
        .atlasPairingStatus(pairing.id)
        .then((result) => {
          if (result.status === 'connected') {
            setView({ state: 'connected', device: result.device })
            onConnected()
          } else if (result.status === 'expired') {
            if (count < MAX_CODES) return show(count + 1)
            setView({ state: 'paused' })
          }
        })
        // One missed answer changes nothing: the next one asks again.
        .catch(() => undefined)
        .finally(() => {
          asking = false
        })
    }, POLL_MS)

    return () => window.clearInterval(timer)
  }, [count, onConnected, pairing, show])

  return (
    <SettingsGroup
      title={t('Phone')}
      description={t('Your Bots keep working on this server. The phone only controls them.')}
      bare
    >
      <SettingsCard>
        {view.state === 'connected' ? (
          <SettingsRow
            icon={<Check className="h-3.5 w-3.5 text-success" strokeWidth={2.4} />}
            label={t('{device} is connected', { device: view.device })}
            description={t('You can sign it out from the list below.')}
          >
            <Button size="sm" variant="secondary" onClick={() => void show(1)}>
              {t('Connect another')}
            </Button>
          </SettingsRow>
        ) : (
          <SettingsRow
            icon={<Smartphone className="h-3.5 w-3.5" strokeWidth={1.8} />}
            label={t('Connect a phone')}
            description={
              view.state === 'unavailable'
                ? t('This server can’t connect phones by code yet.')
                : t('Scan a code in the Ngertiin app. No password to type.')
            }
            disabled={view.state === 'unavailable'}
          >
            {view.state === 'code' ? (
              <Button size="sm" variant="ghost" onClick={() => setView({ state: 'idle' })}>
                {t('Close')}
              </Button>
            ) : (
              view.state !== 'unavailable' && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={view.state === 'starting'}
                  onClick={() => void show(1)}
                >
                  {view.state === 'paused' ? t('Show a new code') : t('Show code')}
                </Button>
              )
            )}
          </SettingsRow>
        )}
        {pairing && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4 px-4 py-5">
            <QrCode
              text={pairing.url}
              label={t('QR code that connects your phone')}
              className="size-[220px]"
            />
            <div className="min-w-[200px] flex-1 text-[13px] leading-relaxed text-secondary">
              <ol className="list-decimal space-y-1.5 pl-4 text-main">
                <li>{t('Open Ngertiin on your phone.')}</li>
                <li>{t('Point it at this code.')}</li>
              </ol>
              <p className="mt-3 tabular-nums">
                {t('A new code comes in {time}.', {
                  time: clock(Date.parse(pairing.expiresAt) - now),
                })}
              </p>
              <p className="mt-3">
                {t('Can’t scan? Type this address in the app:')}
                <span className="mt-0.5 block select-all break-all font-mono text-[12.5px] text-main">
                  {new URL(pairing.url).host}
                </span>
              </p>
            </div>
          </div>
        )}
      </SettingsCard>
    </SettingsGroup>
  )
}
