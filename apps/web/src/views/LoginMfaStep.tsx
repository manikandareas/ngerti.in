import { ArrowLeft } from 'lucide-react'

import { api } from '../api'
import { MfaCodeForm } from '../components/MfaCodeForm'
import { Button } from '../components/ui/button'
import { t } from '../i18n'

import type { UserInfo } from '../types'

/** The last step of a sign-in to an account with two-factor authentication on. */
export function LoginMfaStep({
  mfaToken,
  onLogin,
  onBack,
}: {
  mfaToken: string
  onLogin: (user: UserInfo) => void
  onBack: () => void
}) {
  return (
    <div className="w-full flex flex-col gap-4">
      <MfaCodeForm
        layout="sign-in"
        submitLabel={t('Verify code')}
        onSubmit={async (code) => onLogin(await api.authMfaVerify(mfaToken, code))}
        onPasskey={async () => onLogin(await api.authMfaVerifyPasskey(mfaToken))}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        className="self-center titlebar-no-drag"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t('Back to sign-in')}
      </Button>
    </div>
  )
}
