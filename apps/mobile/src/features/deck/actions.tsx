// The buttons under the card. Whatever a swipe can do, a button here can too.
import { Check, Clock, Fingerprint, MessageCircle, ScanFace, X } from 'lucide-react-native'
import { Platform, View } from 'react-native'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { HoldButton } from '../../kit/hold-button'
import { T } from '../../kit/text'

import type { Way } from './card'
import type { Decision } from './decisions'
import type { Failure } from './use-decisions'

const BIOMETRIC = Platform.OS === 'ios' ? ScanFace : Fingerprint

export function Actions({
  item,
  failure,
  online,
  busy,
  ready,
  onWay,
  onSend,
  onChat,
  onWeb,
  onClear,
}: {
  item: Decision
  failure?: Failure
  online: boolean
  /** A card is on its way out. */
  busy: boolean
  /** What the person picked and typed is complete. */
  ready: boolean
  onWay: (way: Way) => void
  onSend: () => void
  onChat: () => void
  onWeb: () => void
  onClear: () => void
}) {
  const words = copy().deck
  const { source, permission, request, signIn, swipe, destructive } = item

  if (failure === 'expired' || failure === 'elsewhere')
    return <BigButton onPress={onClear}>{words.understood}</BigButton>
  if (!online)
    return (
      <T className="min-h-[52px] text-center text-[15px] leading-relaxed text-secondary">
        {words.offline}
      </T>
    )
  const deny = swipe.deny && (
    <BigButton
      tone="quiet"
      icon={X}
      className="flex-1"
      disabled={busy}
      onPress={() => onWay('deny')}
    >
      {source === 'secret' ? words.skip : words.deny}
    </BigButton>
  )
  const approve = (label: string, icon = Check) => (
    <BigButton
      icon={icon}
      className="flex-1"
      disabled={busy || !ready}
      onPress={() => onWay('approve')}
    >
      {label}
    </BigButton>
  )
  const chat = (
    <BigButton icon={MessageCircle} className="flex-1" onPress={onChat}>
      {words.chat}
    </BigButton>
  )
  const send = (label: string) => (
    <BigButton icon={Check} className="flex-1" disabled={busy || !ready} onPress={onSend}>
      {label}
    </BigButton>
  )
  let main = chat

  if (source === 'plan') main = approve(words.approve.plan)
  else if (signIn) main = approve(words.approve.signin, BIOMETRIC)
  else if (source === 'secret')
    main = request?.secretName ? (
      send(words.save)
    ) : (
      <BigButton className="flex-1" onPress={onWeb}>
        {words.web}
      </BigButton>
    )
  else if (permission?.command && !permission.truncated)
    main = destructive ? (
      <HoldButton onDone={() => onWay('approve')}>{words.hold}</HoldButton>
    ) : (
      approve(words.approve.command)
    )
  else if (source === 'question')
    return (
      <View className="gap-2.5">
        {(ready || request?.multiSelect) && <View className="flex-row">{send(words.send)}</View>}
        <BigButton tone="quiet" icon={Clock} disabled={busy} onPress={() => onWay('snooze')}>
          {words.snooze}
        </BigButton>
      </View>
    )

  return (
    <View className="gap-2.5">
      <View className="flex-row">{main}</View>
      {deny && <View className="flex-row">{deny}</View>}
    </View>
  )
}
