import { useCallback, useState } from 'react'

import { t } from '../../i18n'

import { PairPhone } from './PairPhone'
import { SectionHeader } from './shared'
import { SignedInDevicesSection } from './SignedInDevicesSection'
import { TwoFactorSection } from './TwoFactorSection'

/** Everything that guards the account, on one page as in Linear: where it is signed in, and how. */
export function SecuritySection({ onSignOut }: { onSignOut: () => void }) {
  // A new phone is one more signed-in device, so the list below loads again.
  const [phones, setPhones] = useState(0)
  const onConnected = useCallback(() => setPhones((n) => n + 1), [])

  return (
    <div>
      <SectionHeader title={t('Security')} />
      {/* shortcut: hidden in released builds until the phone app is in the stores (MOB-A21). */}
      {import.meta.env.DEV && <PairPhone onConnected={onConnected} />}
      <SignedInDevicesSection key={phones} onSignOut={onSignOut} />
      <TwoFactorSection onSignOut={onSignOut} />
    </div>
  )
}
