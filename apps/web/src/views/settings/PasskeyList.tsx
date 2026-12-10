import { useState } from 'react'

import { api } from '../../api'
import { MfaCodeDialog } from '../../components/MfaCodeDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { formatDate } from '../members/memberRows'

import { SettingsEmptyRow, SettingsGroup, SettingsRow } from './shared'

import type { MfaStatus } from '../../types'

type Passkey = NonNullable<MfaStatus['passkeys']>[number]

/**
 * Passkeys, another way to answer once two-factor authentication is on. Adding
 * one runs in the browser, where the passkey belongs to localhost.
 */
export function PasskeyList({
  passkeys,
  onChange,
}: {
  passkeys: Passkey[]
  onChange: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Passkey | null>(null)

  async function add() {
    setBusy(true)
    try {
      await api.atlasAddPasskey()
      toast.success(t('Passkey added'))
      onChange()
    } catch (err) {
      toast.apiError(t('Could not add the passkey'), err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsGroup
      title={t('Passkeys')}
      description={t('Use Touch ID, Windows Hello or a security key instead of a code.')}
    >
      {passkeys.length === 0 ? (
        <SettingsEmptyRow
          action={
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void add()}>
              {busy ? t('Waiting for the browser…') : t('Add a passkey')}
            </Button>
          }
        >
          {t('No passkeys added')}
        </SettingsEmptyRow>
      ) : (
        <>
          {passkeys.map((p) => (
            <SettingsRow
              key={p.id}
              label={p.name}
              description={t('Added {date}', { date: formatDate(p.createdAt) })}
            >
              <Button type="button" size="sm" variant="ghost" onClick={() => setRemoving(p)}>
                {t('Remove')}
              </Button>
            </SettingsRow>
          ))}
          <SettingsEmptyRow
            action={
              <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void add()}>
                {busy ? t('Waiting for the browser…') : t('Add a passkey')}
              </Button>
            }
          >
            {null}
          </SettingsEmptyRow>
        </>
      )}
      <MfaCodeDialog
        open={removing !== null}
        title={t('Remove passkey')}
        description={t(
          'This passkey will no longer work for this account. Enter a code to confirm.',
        )}
        submitLabel={t('Remove')}
        onSubmit={async (code) => {
          if (removing) await api.atlasRemovePasskey(removing.id, code)
          setRemoving(null)
          onChange()
        }}
        onClose={() => setRemoving(null)}
      />
    </SettingsGroup>
  )
}
