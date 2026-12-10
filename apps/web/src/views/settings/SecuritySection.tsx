import { t } from '../../i18n'

import { SectionHeader } from './shared'
import { SignedInDevicesSection } from './SignedInDevicesSection'
import { TwoFactorSection } from './TwoFactorSection'

/** Everything that guards the account, on one page as in Linear: where it is signed in, and how. */
export function SecuritySection({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div>
      <SectionHeader
        title={t('Security & access')}
        description={t('Where your account is signed in and what sign-in asks for.')}
      />
      <SignedInDevicesSection onSignOut={onSignOut} />
      <TwoFactorSection onSignOut={onSignOut} />
    </div>
  )
}
