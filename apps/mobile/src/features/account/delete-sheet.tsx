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

type Props = { account: ReturnType<typeof useAccount>; onClose: () => void }

export const DeleteSheet = ({ open, ...rest }: Props & { open: boolean }) => (
  <BottomSheet open={open} title={copy().account.deletion.title} onClose={rest.onClose}>
    <Steps {...rest} />
  </BottomSheet>
)

/** Inside the sheet, so a closed one forgets its codes. */
function Steps({ account, onClose }: Props) {
  const hint = useCSSVariable('--color-tertiary') as string
  const [step, setStep] = useState<Step>('about')
  const [code, setCode] = useState('')
  const [second, setSecond] = useState('')
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState('')
  const words = copy().account.deletion
  const ready =
    step === 'code' ? /^\d{6}$/.test(code.trim()) : step === 'second' && second.trim().length >= 6

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setWrong('')
    try {
      await work()
    } catch (error) {
      const reason = error instanceof ApiError ? error.code : ''

      haptics.warning()
      // Two-step sign-in is on and was last used a while ago.
      if (reason === 'reauth_required') {
        setStep('second')

        return
      }
      // The last code still works, so there is something to type.
      if (reason === 'otp_cooldown') setStep('code')
      setWrong(
        Object.hasOwn(words.refused, reason)
          ? words.refused[reason as keyof typeof words.refused]
          : words.failed,
      )
    } finally {
      setBusy(false)
    }
  }
  const send = () =>
    run(async () => {
      await account.sendDeletionCode()
      setCode('')
      setStep('code')
    })
  const request = () =>
    run(async () => {
      if (step === 'second') {
        await account.reauth(second.trim())
        // What can go wrong from here on is the e-mail's code.
        setStep('code')
      }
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
      {ready && !busy && (
        <HoldButton className="" onDone={() => void request()}>
          {words.hold}
        </HoldButton>
      )}
      {step !== 'second' && (
        <BigButton tone="quiet" disabled={busy} onPress={() => void send()}>
          {step === 'about' ? words.send : words.again}
        </BigButton>
      )}
    </View>
  )
}
