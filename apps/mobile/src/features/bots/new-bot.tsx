// Making a Bot: shuffle a face, give it a name, choose where it works.
import { useRouter } from 'expo-router'
import { Dices } from 'lucide-react-native'
import { useState } from 'react'
import { TextInput, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import { useCSSVariable } from 'uniwind'

import { ApiError } from '../../api/client'
import { useDevices } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Choice } from '../../kit/choice'
import { Sprite } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Page } from '../../kit/page'
import { Press } from '../../kit/press'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { useOnline } from '../../kit/use-now'
import { useComputers } from '../account/computers'

import { useCreateBot } from './bots'
import { shuffle } from './recipe'

const HOP = { stiffness: 420, damping: 13 }

export function NewBot() {
  const router = useRouter()
  const online = useOnline()
  const reduced = useReducedMotion()
  const { bottom } = useInsets()
  const hint = useCSSVariable('--color-tertiary') as string
  const awake = (useDevices().data ?? []).filter(({ online: on }) => on)
  const { rows: computers } = useComputers()
  const create = useCreateBot()
  const [avatar, setAvatar] = useState(shuffle)
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<string>()
  const [busy, setBusy] = useState(false)
  const turn = useSharedValue(0)
  const size = useSharedValue(1)
  const hop = useAnimatedStyle(() => ({
    transform: [{ rotate: `${turn.get()}deg` }, { scale: size.get() }],
  }))
  // One that has an agent, which is what a Bot runs on.
  const ready = awake.find(({ deviceId }) =>
    computers.some(({ id, runtimes }) => id === deviceId && runtimes.length > 0),
  )
  const home = chosen ?? (ready ?? awake[0])?.deviceId
  const words = copy().newBot

  function roll() {
    haptics.threshold()
    setAvatar(shuffle())
    if (reduced) return
    turn.set(-14)
    size.set(0.8)
    turn.set(withSpring(0, HOP))
    size.set(withSpring(1, HOP))
  }

  async function join() {
    if (busy || !home) return
    setBusy(true)
    try {
      const chat = await create({ name: name.trim(), avatar, deviceId: home })

      haptics.success()
      router.replace(`/chat/${chat}`)
    } catch (error) {
      haptics.warning()
      snack.show({
        text:
          error instanceof ApiError && error.code === 'no_runtime' ? words.noAgent : words.failed,
      })
      setBusy(false)
    }
  }

  return (
    <View className="flex-1 bg-surface-canvas">
      <Page title={words.title}>
        <Press
          still
          accessibilityLabel={words.shuffle}
          onPress={roll}
          className="min-h-[300px] items-center justify-center pb-10"
        >
          <Animated.View style={hop}>
            <Sprite avatar={avatar} size={224} state="idle" />
          </Animated.View>
          <View className="absolute bottom-1 min-h-11 flex-row items-center gap-2 rounded-full bg-surface-sunken px-5">
            <Icon of={Dices} size={19} />
            <T className="text-[15px] font-medium">{words.shuffle}</T>
          </View>
        </Press>
        <TextInput
          value={name}
          onChangeText={setName}
          maxLength={120}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          accessibilityLabel={words.name}
          placeholder={words.name}
          placeholderTextColor={hint}
          className="mt-6 px-5 text-center text-[32px] font-semibold tracking-[-0.6px] text-primary"
        />
        <T accessibilityRole="header" className="mb-3 mt-7 px-5 font-semibold">
          {words.where}
        </T>
        <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2.5 px-5">
          {awake.map(({ deviceId, label }) => (
            <View key={deviceId} className="min-w-[45%] flex-1">
              <Choice on={deviceId === home} title={label} onPress={() => setChosen(deviceId)} />
            </View>
          ))}
        </View>
        {!awake.length && <T className="px-5 text-secondary">{words.noComputer}</T>}
      </Page>
      <View style={{ paddingBottom: bottom + 8 }} className="px-5 pt-2">
        <BigButton disabled={busy || !online || !home || !name.trim()} onPress={() => void join()}>
          {busy ? words.joining : words.join}
        </BigButton>
      </View>
    </View>
  )
}
