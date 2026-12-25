// Asking for the account to be deleted: a code from the e-mail, then a long press.
import { useState } from 'react'
import { TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { ApiError } from '../../api/client'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { haptics } from '../../kit/haptics'
import { HoldButton } from '../../kit/hold-button'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import type { useAccount } from './account'

type Step = 'about' | 'code' | 'second'

export function DeleteSheet({
  account,
  open,
  onClose,
}: {
  account: ReturnType<typeof useAccount>
  open: boolean
  onClose: () => void
}) {
  const hint = useCSSVariable('--color-tertiary') as string
  const [step, setStep] = useState<Step>('about')
  const [code, setCode] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  const words = copy().account.deletion

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setWrong('')
    try {
      await work()
    } catch (error) {
      haptics.warning()
      // Two-step sign-in is on and was last used a while ago.
      if (error instanceof ApiError && error.code === 'reauth_required') setStep('second')
      else setWrong(error instanceof ApiError && error.status < 500 ? words.wrong : words.failed)
    } finally {
      setBusy(false)
    }
  }
  const request = () =>
    run(async () => {
      if (step === 'second') await account.reauth(second.trim())
      await account.requestDeletion({ code: code.trim() })
      haptics.success()
      snack.show({ text: words.done })
      onClose()
    })
  const field = (value: string, onChange: (text: string) => void, label: string) => (
    <TextInput
      value={value}
      onChangeText={onChange}
      autoFocus
      autoCapitalize="none"
      autoCorrect={false}
      keyboardType={step === 'code' ? 'number-pad' : 'default'}
      textContentType="oneTimeCode"
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={hint}
      className="min-h-14 rounded-[18px] bg-surface-sunken px-5 text-[21px] text-primary"
    />
  )

  return (
    <BottomSheet open={open} title={words.title} onClose={onClose}>
      <View className="gap-4 px-6 pb-2">
        <T className="leading-snug text-secondary">
          {step === 'about'
            ? words.about
            : step === 'code'
              ? words.sent(account.person?.email ?? '')
              : words.second}
        </T>
        {step === 'code' && field(code, setCode, words.code)}
        {step === 'second' && field(second, setSecond, words.secondCode)}
        {wrong !== '' && (
          <T accessibilityLiveRegion="polite" className="text-[15px] text-status-danger">
            {wrong}
          </T>
        )}
        {step === 'about' ? (
          <BigButton
            tone="quiet"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await account.sendDeletionCode()
                setStep('code')
              })
            }
          >
            {words.send}
          </BigButton>
        ) : (
          (step === 'code' ? code : second).trim().length >= 6 &&
          !busy && (
            <HoldButton className="" onDone={() => void request()}>
              {words.hold}
            </HoldButton>
          )
        )}
      </View>
    </BottomSheet>
  )
}
